// Package echo is a demo receiver for local development and load tests. It
// verifies signatures when WIREPOST_ECHO_SECRET is set and can fail on purpose
// (?fail=0.3 fails 30% of requests, ?delay=200ms slows each one) so retries
// and the dashboard have something to show.
package echo

import (
	"io"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"strconv"
	"time"

	"github.com/AuZanPs/wirepost/pkg/webhook"
)

// Handler returns the receiver. secret may be empty to skip verification.
func Handler(secret string, log *slog.Logger) http.Handler {
	var verifier *webhook.Verifier
	if secret != "" {
		verifier, _ = webhook.NewVerifier(secret)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		q := r.URL.Query()
		if d, err := time.ParseDuration(q.Get("delay")); err == nil && d > 0 && d < 30*time.Second {
			time.Sleep(d)
		}
		if verifier != nil {
			if err := verifier.Verify(r.Header, body); err != nil {
				http.Error(w, err.Error(), http.StatusUnauthorized)
				return
			}
		}
		if p, err := strconv.ParseFloat(q.Get("fail"), 64); err == nil && rand.Float64() < p { //nolint:gosec // demo
			http.Error(w, "simulated failure", http.StatusServiceUnavailable)
			return
		}
		log.Info("webhook received", "id", r.Header.Get(webhook.HeaderID), "bytes", len(body))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	})
}
