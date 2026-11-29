package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"golang.org/x/time/rate"

	"github.com/AuZanPs/wirepost/internal/auth"
	"github.com/AuZanPs/wirepost/internal/store"
)

type ctxKey int

const (
	keyRequestID ctxKey = iota
	keyOrg
	keyAPIKey
	keyApp
	keyPortal
)

func requestID(ctx context.Context) string {
	id, _ := ctx.Value(keyRequestID).(string)
	return id
}

func orgFrom(ctx context.Context) store.Org {
	o, _ := ctx.Value(keyOrg).(store.Org)
	return o
}

func appFrom(ctx context.Context) store.App {
	a, _ := ctx.Value(keyApp).(store.App)
	return a
}

func isPortal(ctx context.Context) bool {
	p, _ := ctx.Value(keyPortal).(bool)
	return p
}

// withRequestID tags each request; Cloud Run's trace header is reused when present.
func withRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if id == "" || len(id) > 64 {
			b := make([]byte, 8)
			_, _ = rand.Read(b)
			id = "req_" + hex.EncodeToString(b)
		}
		w.Header().Set("X-Request-Id", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), keyRequestID, id)))
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusRecorder) Write(b []byte) (int, error) {
	if s.status == 0 {
		s.status = http.StatusOK
	}
	n, err := s.ResponseWriter.Write(b)
	s.bytes += n
	return n, err
}

// withAccessLog writes one structured line per request, in Cloud Logging's
// httpRequest shape so the console renders it natively.
func withAccessLog(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			rec := &statusRecorder{ResponseWriter: w}
			next.ServeHTTP(rec, r)
			if r.URL.Path == "/healthz" || strings.HasPrefix(r.URL.Path, "/assets/") {
				return
			}
			level := slog.LevelInfo
			if rec.status >= 500 {
				level = slog.LevelError
			}
			log.LogAttrs(r.Context(), level, "request",
				slog.String("request_id", requestID(r.Context())),
				slog.Group("httpRequest",
					slog.String("requestMethod", r.Method),
					slog.String("requestUrl", r.URL.Path),
					slog.Int("status", rec.status),
					slog.Int("responseSize", rec.bytes),
					slog.String("latency", time.Since(start).String()),
					slog.String("userAgent", r.UserAgent()),
				),
			)
		})
	}
}

func withRecover(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if v := recover(); v != nil {
					log.ErrorContext(r.Context(), "panic", "panic", v, "path", r.URL.Path)
					writeError(w, r, http.StatusInternalServerError, "internal", "Something went wrong on our side.")
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

func withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if !strings.HasPrefix(r.URL.Path, "/v1/") {
			h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "+
				"font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
		}
		next.ServeHTTP(w, r)
	})
}

func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if t, ok := strings.CutPrefix(h, "Bearer "); ok {
		return strings.TrimSpace(t)
	}
	return ""
}

// requireKey authenticates a secret key and enforces its rate limit.
func (s *Server) requireKey(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := bearer(r)
		switch {
		case token == "":
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "Send a secret key as `Authorization: Bearer wp_sk_...`.")
			return
		case strings.HasPrefix(token, auth.PortalTokenPrefix):
			writeError(w, r, http.StatusForbidden, "forbidden", "Portal tokens can only call /v1/portal routes.")
			return
		case !strings.HasPrefix(token, auth.SecretKeyPrefix):
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "Unrecognized key format.")
			return
		}
		org, key, err := s.store.Authenticate(r.Context(), auth.HashKey(token))
		if err != nil {
			if err == store.ErrNotFound {
				writeError(w, r, http.StatusUnauthorized, "unauthorized", "Invalid or revoked key.")
				return
			}
			s.writeStoreError(w, r, err, "Key")
			return
		}
		if !s.limiter.allow(key.ID, w) {
			writeError(w, r, http.StatusTooManyRequests, "rate_limited", "Too many requests. Slow down and retry.")
			return
		}
		go func() { _ = s.store.TouchKey(context.WithoutCancel(r.Context()), key.ID) }()
		ctx := context.WithValue(r.Context(), keyOrg, org)
		ctx = context.WithValue(ctx, keyAPIKey, key)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// requirePortal authenticates a portal token and pins the request to its app.
func (s *Server) requirePortal(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, err := s.signer.Parse(bearer(r), time.Now())
		if err != nil {
			msg := "Invalid portal token."
			if err == auth.ErrExpired {
				msg = "This portal link has expired. Ask for a new one."
			}
			writeError(w, r, http.StatusUnauthorized, "unauthorized", msg)
			return
		}
		app, err := s.store.GetApp(r.Context(), claims.OrgID, claims.AppID)
		if err != nil {
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "This portal link is no longer valid.")
			return
		}
		if !s.limiter.allow("portal:"+claims.AppID, w) {
			writeError(w, r, http.StatusTooManyRequests, "rate_limited", "Too many requests. Slow down and retry.")
			return
		}
		ctx := context.WithValue(r.Context(), keyOrg, store.Org{ID: claims.OrgID})
		ctx = context.WithValue(ctx, keyApp, app)
		ctx = context.WithValue(ctx, keyPortal, true)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// limiter is a per-key token bucket. It is per instance, which is the right
// trade-off for abuse protection; plan quotas are enforced in Postgres.
type limiter struct {
	mu      sync.Mutex
	buckets map[string]*bucket
	rps     rate.Limit
	burst   int
}

type bucket struct {
	lim  *rate.Limiter
	seen time.Time
}

func newLimiter(rps float64, burst int) *limiter {
	l := &limiter{buckets: map[string]*bucket{}, rps: rate.Limit(rps), burst: burst}
	go func() {
		for range time.Tick(time.Minute) {
			l.mu.Lock()
			for k, b := range l.buckets {
				if time.Since(b.seen) > 5*time.Minute {
					delete(l.buckets, k)
				}
			}
			l.mu.Unlock()
		}
	}()
	return l
}

func (l *limiter) allow(key string, w http.ResponseWriter) bool {
	l.mu.Lock()
	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{lim: rate.NewLimiter(l.rps, l.burst)}
		l.buckets[key] = b
	}
	b.seen = time.Now()
	l.mu.Unlock()
	if b.lim.Allow() {
		return true
	}
	w.Header().Set("Retry-After", "1")
	return false
}

func clientIP(r *http.Request) string {
	// Cloud Run puts the client first in X-Forwarded-For.
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		first, _, _ := strings.Cut(xff, ",")
		return strings.TrimSpace(first)
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
