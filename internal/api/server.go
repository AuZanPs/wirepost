// Package api is Wirepost's HTTP layer: the public REST API, the customer
// portal API, billing, the embedded dashboard and the dispatcher's internal
// routes.
package api

import (
	"io/fs"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/AuZanPs/wirepost/internal/auth"
	"github.com/AuZanPs/wirepost/internal/billing"
	"github.com/AuZanPs/wirepost/internal/config"
	"github.com/AuZanPs/wirepost/internal/delivery"
	"github.com/AuZanPs/wirepost/internal/queue"
	"github.com/AuZanPs/wirepost/internal/store"
	"github.com/AuZanPs/wirepost/internal/telemetry"
)

// Server holds the dependencies shared by handlers.
type Server struct {
	cfg       config.Config
	store     *store.Store
	publisher queue.Publisher
	signer    *auth.Signer
	billing   billing.Provider
	metrics   *telemetry.Metrics
	log       *slog.Logger
	version   string

	engine  *delivery.Engine
	sweeper *delivery.Sweeper

	limiter       *limiter
	signupLimiter *limiter

	quotaMu    sync.Mutex
	quotaCache map[string]quotaEntry
}

type quotaEntry struct {
	used int
	at   time.Time
}

// Deps are the Server's collaborators.
type Deps struct {
	Config    config.Config
	Store     *store.Store
	Publisher queue.Publisher
	Billing   billing.Provider
	Metrics   *telemetry.Metrics
	Log       *slog.Logger
	Version   string
	Engine    *delivery.Engine
	Sweeper   *delivery.Sweeper
}

// New builds a Server.
func New(d Deps) *Server {
	return &Server{
		cfg:           d.Config,
		store:         d.Store,
		publisher:     d.Publisher,
		signer:        auth.NewSigner(d.Config.TokenSecret),
		billing:       d.Billing,
		metrics:       d.Metrics,
		log:           d.Log,
		version:       d.Version,
		engine:        d.Engine,
		sweeper:       d.Sweeper,
		limiter:       newLimiter(50, 200),
		signupLimiter: newLimiter(5.0/3600, 5),
		quotaCache:    map[string]quotaEntry{},
	}
}

func (s *Server) base(r chi.Router) {
	r.Use(withRequestID, withRecover(s.log), withAccessLog(s.log), withSecurityHeaders)
	r.Get("/healthz", s.healthz)
	r.Get("/readyz", s.readyz)
}

// APIHandler serves the public API and, when dist is non-nil, the dashboard.
func (s *Server) APIHandler(dist fs.FS) http.Handler {
	r := chi.NewRouter()
	s.base(r)

	r.Route("/v1", func(r chi.Router) {
		r.Post("/signup", s.signup)
		r.Post("/billing/webhook", s.billingWebhook)

		r.Group(func(r chi.Router) {
			r.Use(s.requireKey)
			r.Get("/me", s.me)
			r.Get("/stats", s.orgStats)

			r.Get("/billing", s.billingStatus)
			r.Post("/billing/checkout", s.billingCheckout)
			r.Post("/billing/portal", s.billingPortal)

			r.Get("/event-types", s.listEventTypes)
			r.Post("/event-types", s.upsertEventType)
			r.Delete("/event-types/{name}", s.archiveEventType)

			r.Get("/apps", s.listApps)
			r.Post("/apps", s.createApp)
			r.Route("/apps/{appId}", func(r chi.Router) {
				r.Use(s.loadApp)
				r.Get("/", s.getApp)
				r.Patch("/", s.updateApp)
				r.Delete("/", s.deleteApp)
				r.Post("/portal-tokens", s.mintPortalToken)
				s.appRoutes(r)
			})

			r.Get("/deliveries/{deliveryId}", s.getDelivery)
			r.Post("/deliveries/{deliveryId}/retry", s.retryDelivery)
		})

		r.Route("/portal", func(r chi.Router) {
			r.Use(s.requirePortal)
			r.Get("/app", s.getApp)
			r.Get("/event-types", s.listEventTypes)
			r.Get("/deliveries/{deliveryId}", s.getDelivery)
			r.Post("/deliveries/{deliveryId}/retry", s.retryDelivery)
			s.appRoutes(r)
		})

		r.NotFound(func(w http.ResponseWriter, r *http.Request) {
			writeError(w, r, http.StatusNotFound, "not_found", "No such route.")
		})
		r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
			writeError(w, r, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed on this route.")
		})
	})

	if dist != nil {
		r.Handle("/*", spaHandler(dist))
	}
	return otelhttp.NewHandler(r, "api", otelhttp.WithFilter(func(r *http.Request) bool {
		return r.URL.Path != "/healthz"
	}))
}

// appRoutes are shared by the dashboard API (under /apps/{appId}) and the
// portal API (pinned to the token's app).
func (s *Server) appRoutes(r chi.Router) {
	r.Get("/endpoints", s.listEndpoints)
	r.Post("/endpoints", s.createEndpoint)
	r.Route("/endpoints/{endpointId}", func(r chi.Router) {
		r.Get("/", s.getEndpoint)
		r.Patch("/", s.updateEndpoint)
		r.Delete("/", s.deleteEndpoint)
		r.Get("/secret", s.getSecret)
		r.Post("/secret/rotate", s.rotateSecret)
		r.Post("/test", s.testEndpoint)
		r.Post("/recover", s.recoverEndpoint)
		r.Get("/stats", s.endpointStats)
	})
	r.Get("/messages", s.listMessages)
	r.Post("/messages", s.publish)
	r.Get("/messages/{messageId}", s.getMessage)
	r.Get("/deliveries", s.listDeliveries)
}

// DispatcherHandler serves the internal routes Pub/Sub and Cloud Scheduler call.
func (s *Server) DispatcherHandler() http.Handler {
	r := chi.NewRouter()
	s.base(r)
	r.Group(func(r chi.Router) {
		r.Use(s.requirePush)
		r.Post("/internal/pubsub/push", s.pubsubPush)
		r.Post("/internal/sweep", s.sweep)
	})
	return otelhttp.NewHandler(r, "dispatcher", otelhttp.WithFilter(func(r *http.Request) bool {
		return r.URL.Path != "/healthz"
	}))
}

func (s *Server) healthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": s.version})
}

func (s *Server) readyz(w http.ResponseWriter, r *http.Request) {
	if err := s.store.Ping(r.Context()); err != nil {
		writeError(w, r, http.StatusServiceUnavailable, "not_ready", "Database is not reachable.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
}
