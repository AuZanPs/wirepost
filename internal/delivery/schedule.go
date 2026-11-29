package delivery

import (
	"math/rand/v2"
	"net/http"
	"strconv"
	"time"
)

// MaxRetryAfter caps how long a receiver's Retry-After can push the next attempt.
const MaxRetryAfter = 6 * time.Hour

// NextDelay returns the wait before the attempt after `done` attempts, and
// false when the schedule is exhausted. Delays get ±10% jitter so a burst of
// failures against one receiver doesn't come back as one synchronized burst.
func NextDelay(schedule []time.Duration, done int, retryAfter time.Duration) (time.Duration, bool) {
	if done >= len(schedule) {
		return 0, false
	}
	d := schedule[done]
	if d > 0 {
		jitter := float64(d) * 0.1 * (rand.Float64()*2 - 1) //nolint:gosec // jitter, not security
		d += time.Duration(jitter)
	}
	if retryAfter > d {
		d = min(retryAfter, MaxRetryAfter)
	}
	return d, true
}

// RetryAfter parses a Retry-After header (seconds or HTTP date).
func RetryAfter(h http.Header, now time.Time) time.Duration {
	v := h.Get("Retry-After")
	if v == "" {
		return 0
	}
	if secs, err := strconv.Atoi(v); err == nil && secs > 0 {
		return time.Duration(secs) * time.Second
	}
	if t, err := http.ParseTime(v); err == nil && t.After(now) {
		return t.Sub(now)
	}
	return 0
}
