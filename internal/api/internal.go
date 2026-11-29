package api

import (
	"context"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
	"google.golang.org/api/idtoken"

	"github.com/AuZanPs/wirepost/internal/queue"
)

// pushVerifier checks the OIDC token Pub/Sub and Cloud Scheduler attach.
type pushVerifier struct {
	audience string
	allowed  map[string]bool
}

// requirePush rejects internal calls without a valid Google-signed token for
// one of the allowed service accounts. With no audience configured (local
// development) it is open, and production config refuses to start that way.
func (s *Server) requirePush(next http.Handler) http.Handler {
	if s.cfg.PushAudience == "" {
		return next
	}
	v := &pushVerifier{audience: s.cfg.PushAudience, allowed: map[string]bool{}}
	for _, e := range strings.Split(s.cfg.PushSAEmail, ",") {
		if e = strings.TrimSpace(e); e != "" {
			v.allowed[e] = true
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		payload, err := idtoken.Validate(r.Context(), bearer(r), v.audience)
		if err != nil {
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "Invalid push token.")
			return
		}
		email, _ := payload.Claims["email"].(string)
		verified, _ := payload.Claims["email_verified"].(bool)
		if len(v.allowed) > 0 && (!verified || !v.allowed[email]) {
			writeError(w, r, http.StatusForbidden, "forbidden", "Caller is not allowed.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

type pushEnvelope struct {
	Message struct {
		Data       []byte            `json:"data"`
		Attributes map[string]string `json:"attributes"`
		MessageID  string            `json:"messageId"`
	} `json:"message"`
	Subscription string `json:"subscription"`
}

// pubsubPush runs one attempt. It answers 2xx once the attempt is recorded,
// even if the webhook failed: retries are scheduled in Postgres, not by
// Pub/Sub. A 5xx means our own failure and lets Pub/Sub redeliver.
func (s *Server) pubsubPush(w http.ResponseWriter, r *http.Request) {
	var env pushEnvelope
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || json.Unmarshal(body, &env) != nil {
		writeError(w, r, http.StatusBadRequest, "bad_request", "Invalid push envelope.")
		return
	}
	var msg queue.Message
	if err := json.Unmarshal(env.Message.Data, &msg); err != nil || msg.DeliveryID == "" {
		w.WriteHeader(http.StatusNoContent) // malformed: ack so it doesn't loop
		return
	}
	ctx := otel.GetTextMapPropagator().Extract(r.Context(), propagation.MapCarrier(env.Message.Attributes))
	ctx, cancel := context.WithTimeout(ctx, s.engine.Lease())
	defer cancel()
	if err := s.engine.HandleID(ctx, msg.DeliveryID); err != nil {
		s.log.ErrorContext(ctx, "handle delivery", "delivery_id", msg.DeliveryID, "err", err)
		writeError(w, r, http.StatusInternalServerError, "internal", "Attempt not recorded.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) sweep(w http.ResponseWriter, r *http.Request) {
	res, err := s.sweeper.Run(r.Context(), 40*time.Second)
	if err != nil {
		s.log.ErrorContext(r.Context(), "sweep", "err", err)
		writeError(w, r, http.StatusInternalServerError, "internal", "Sweep failed.")
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// spaHandler serves the dashboard: hashed assets are cached for a year, every
// other path falls back to index.html for client-side routing.
func spaHandler(dist fs.FS) http.Handler {
	files := http.FileServerFS(dist)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if p != "" {
			if st, err := fs.Stat(dist, p); err == nil && !st.IsDir() {
				if strings.HasPrefix(p, "assets/") || strings.HasPrefix(p, "fonts/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				files.ServeHTTP(w, r)
				return
			}
		}
		index, err := fs.ReadFile(dist, "index.html")
		if err != nil {
			http.Error(w, "Dashboard not built. Run `pnpm --dir web build`.", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(index)
	})
}
