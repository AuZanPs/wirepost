package delivery

import (
	"context"
	"log/slog"
	"time"

	"github.com/AuZanPs/wirepost/internal/queue"
	"github.com/AuZanPs/wirepost/internal/store"
	"github.com/AuZanPs/wirepost/internal/telemetry"
)

// Sweeper re-enqueues retries that came due, catches publishes that were lost,
// disables endpoints that have failed for days and enforces retention. On
// Cloud Run it runs when Cloud Scheduler calls /internal/sweep.
type Sweeper struct {
	Store         *store.Store
	Publisher     queue.Publisher
	Metrics       *telemetry.Metrics
	Log           *slog.Logger
	RetentionDays int
}

// SweepResult reports one pass.
type SweepResult struct {
	Enqueued         int   `json:"enqueued"`
	Due              int64 `json:"due"`
	DisabledEndpoint int   `json:"disabledEndpoints"`
	Deleted          int64 `json:"deletedMessages"`
}

// Run does one pass. When the queue is not external (polling workers), it only
// does housekeeping because workers find due rows themselves.
func (s *Sweeper) Run(ctx context.Context, budget time.Duration) (SweepResult, error) {
	var res SweepResult
	deadline := time.Now().Add(budget)

	if s.Publisher.External() {
		for time.Now().Before(deadline) {
			idList, err := s.Store.MarkEnqueued(ctx, 500)
			if err != nil {
				return res, err
			}
			if len(idList) == 0 {
				break
			}
			if err := s.Publisher.Publish(ctx, idList); err != nil {
				_ = s.Store.ClearEnqueued(context.WithoutCancel(ctx), idList)
				return res, err
			}
			res.Enqueued += len(idList)
			if len(idList) < 500 {
				break
			}
		}
	}

	due, err := s.Store.CountDue(ctx)
	if err != nil {
		return res, err
	}
	res.Due = due
	if s.Metrics != nil {
		s.Metrics.DueDeliveries.Record(ctx, due)
	}

	if res.DisabledEndpoint, err = s.Store.DisableStaleEndpoints(ctx, StaleEndpointAfter); err != nil {
		return res, err
	}
	if s.RetentionDays > 0 {
		if res.Deleted, err = s.Store.Cleanup(ctx, s.RetentionDays, 2000); err != nil {
			return res, err
		}
	}
	s.Log.Info("sweep", "event", "sweep", "enqueued", res.Enqueued, "due", res.Due,
		"disabled_endpoints", res.DisabledEndpoint, "deleted_messages", res.Deleted)
	return res, nil
}

// Loop runs Run every interval until ctx ends (local and self-host mode).
func (s *Sweeper) Loop(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		if _, err := s.Run(ctx, interval/2); err != nil && ctx.Err() == nil {
			s.Log.Error("sweep failed", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}
