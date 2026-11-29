package delivery

import (
	"context"
	"errors"
	"log/slog"
	"strconv"
	"sync"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"
	"golang.org/x/time/rate"

	"github.com/AuZanPs/wirepost/internal/store"
	"github.com/AuZanPs/wirepost/internal/telemetry"
)

// StaleEndpointAfter is how long an endpoint may fail with no success before
// it is disabled automatically.
const StaleEndpointAfter = 5 * 24 * time.Hour

// Store is the part of the data layer the engine needs.
type Store interface {
	Claim(ctx context.Context, id string, lease time.Duration) (store.Work, error)
	ClaimDue(ctx context.Context, limit int, lease time.Duration) ([]store.Work, error)
	RecordAttempt(ctx context.Context, w store.Work, o store.Outcome) error
	Defer(ctx context.Context, id string, until time.Time) error
	Cancel(ctx context.Context, id, reason string) error
}

// Engine runs attempts: send, classify, record, schedule.
type Engine struct {
	store    Store
	sender   *Sender
	schedule []time.Duration
	lease    time.Duration
	metrics  *telemetry.Metrics
	log      *slog.Logger
	tracer   trace.Tracer

	mu       sync.Mutex
	limiters map[string]*rate.Limiter
}

// NewEngine builds an Engine. lease must exceed the HTTP timeout.
func NewEngine(st Store, sender *Sender, schedule []time.Duration, requestTimeout time.Duration,
	m *telemetry.Metrics, log *slog.Logger) *Engine {
	return &Engine{
		store:    st,
		sender:   sender,
		schedule: schedule,
		lease:    requestTimeout + 30*time.Second,
		metrics:  m,
		log:      log,
		tracer:   otel.Tracer(telemetry.Tracer),
		limiters: map[string]*rate.Limiter{},
	}
}

// Lease is how long a claim protects a delivery from other workers.
func (e *Engine) Lease() time.Duration { return e.lease }

// HandleID claims and processes one delivery by ID (the Pub/Sub path). A
// delivery that isn't due or is held elsewhere is skipped without error, which
// is what makes at-least-once delivery from Pub/Sub safe.
func (e *Engine) HandleID(ctx context.Context, id string) error {
	w, err := e.store.Claim(ctx, id, e.lease)
	if errors.Is(err, store.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	return e.Process(ctx, w)
}

// Process runs one attempt for claimed work.
func (e *Engine) Process(ctx context.Context, w store.Work) error {
	ctx, span := e.tracer.Start(ctx, "delivery.attempt", trace.WithAttributes(
		attribute.String("wirepost.delivery_id", w.DeliveryID),
		attribute.String("wirepost.endpoint_id", w.Endpoint.ID),
		attribute.String("wirepost.event_type", w.EventType),
		attribute.Int("wirepost.attempt", w.Attempts+1),
	))
	defer span.End()

	if w.Endpoint.Disabled {
		span.SetAttributes(attribute.String("wirepost.outcome", "canceled"))
		return e.store.Cancel(ctx, w.DeliveryID, "Endpoint disabled")
	}
	if wait := e.reserve(w.Endpoint); wait > 0 {
		span.SetAttributes(attribute.String("wirepost.outcome", "rate_limited"))
		return e.store.Defer(ctx, w.DeliveryID, time.Now().Add(wait))
	}

	res := e.sender.Send(ctx, w)
	out := e.classify(w, res)

	outcome := "failure"
	switch {
	case out.Succeeded:
		outcome = "success"
	case res.Err != nil:
		outcome = "error"
	}
	if e.metrics != nil {
		attrs := metric.WithAttributes(attribute.String("outcome", outcome))
		e.metrics.Attempts.Add(ctx, 1, attrs)
		e.metrics.DeliveryDuration.Record(ctx, float64(res.Duration.Milliseconds()), attrs)
		if out.Succeeded && w.Attempts == 0 {
			e.metrics.EndToEndLatency.Record(ctx, float64(time.Since(w.MessageAt).Milliseconds()))
		}
	}
	span.SetAttributes(attribute.String("wirepost.outcome", outcome), attribute.Int("http.response.status_code", res.StatusCode))
	if !out.Succeeded {
		span.SetStatus(codes.Error, outcome)
	}

	if err := e.store.RecordAttempt(context.WithoutCancel(ctx), w, out); err != nil {
		span.RecordError(err)
		return err
	}
	e.log.LogAttrs(ctx, slog.LevelInfo, "delivery attempt",
		slog.String("event", "delivery.attempt"),
		slog.String("delivery_id", w.DeliveryID),
		slog.String("org_id", w.OrgID),
		slog.String("endpoint_id", w.Endpoint.ID),
		slog.Int("attempt", w.Attempts+1),
		slog.Int("status", res.StatusCode),
		slog.String("outcome", outcome),
		slog.Int64("duration_ms", res.Duration.Milliseconds()),
	)
	return nil
}

// classify maps an HTTP result onto the delivery's next state.
func (e *Engine) classify(w store.Work, res Result) store.Outcome {
	out := store.Outcome{
		DurationMs:      int(res.Duration.Milliseconds()),
		ResponseBody:    res.Body,
		ResponseHeaders: flatten(res.ResponseHeaders, false),
		RequestHeaders:  res.RequestHeaders,
	}
	if res.StatusCode != 0 {
		code := res.StatusCode
		out.StatusCode = &code
	}
	if res.Err != nil {
		msg := res.Err.Error()
		out.Error = &msg
	} else if res.StatusCode < 200 || res.StatusCode > 299 {
		msg := "HTTP " + strconv.Itoa(res.StatusCode)
		out.Error = &msg
	}

	if res.Err == nil && res.StatusCode >= 200 && res.StatusCode <= 299 {
		out.Succeeded = true
		return out
	}
	if res.StatusCode == 410 {
		out.DisableEndpoint = "Endpoint returned 410 Gone"
		return out
	}
	retryAfter := time.Duration(0)
	if res.StatusCode == 429 || res.StatusCode == 503 {
		retryAfter = RetryAfter(res.ResponseHeaders, time.Now())
	}
	if delay, ok := NextDelay(e.schedule, w.Attempts+1, retryAfter); ok {
		next := time.Now().Add(delay)
		out.NextAttemptAt = &next
	}
	return out
}

// reserve applies the endpoint's rate limit, returning how long to wait (0 = go).
func (e *Engine) reserve(ep store.Endpoint) time.Duration {
	if ep.RateLimitPerSec == nil || *ep.RateLimitPerSec <= 0 {
		return 0
	}
	e.mu.Lock()
	lim, ok := e.limiters[ep.ID]
	if !ok || lim.Limit() != rate.Limit(*ep.RateLimitPerSec) {
		lim = rate.NewLimiter(rate.Limit(*ep.RateLimitPerSec), *ep.RateLimitPerSec)
		e.limiters[ep.ID] = lim
	}
	e.mu.Unlock()
	r := lim.Reserve()
	if d := r.Delay(); d > 0 {
		r.Cancel()
		return max(d, 100*time.Millisecond)
	}
	return 0
}
