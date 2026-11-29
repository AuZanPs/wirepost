package delivery

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AuZanPs/wirepost/internal/queue"
	"github.com/AuZanPs/wirepost/internal/store"
)

// Worker polls Postgres for due deliveries. It is the queue in self-hosted and
// local mode, and needs nothing but the database.
type Worker struct {
	Engine      *Engine
	Store       Store
	Pool        *pgxpool.Pool
	Concurrency int
	Log         *slog.Logger
	// PollInterval bounds the latency of retries; new messages arrive through
	// LISTEN/NOTIFY and start immediately.
	PollInterval time.Duration
}

// Run blocks until ctx is canceled, then waits for in-flight attempts.
func (w *Worker) Run(ctx context.Context) error {
	if w.Concurrency <= 0 {
		w.Concurrency = 16
	}
	if w.PollInterval <= 0 {
		w.PollInterval = time.Second
	}
	jobs := make(chan store.Work, w.Concurrency)
	var wg sync.WaitGroup
	for i := 0; i < w.Concurrency; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for job := range jobs {
				// Detach from shutdown so an attempt in flight finishes and is recorded.
				attemptCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), w.Engine.Lease())
				if err := w.Engine.Process(attemptCtx, job); err != nil {
					w.Log.Error("process delivery", "delivery_id", job.DeliveryID, "err", err)
				}
				cancel()
			}
		}()
	}

	wake := make(chan struct{}, 1)
	if w.Pool != nil {
		go w.listen(ctx, wake)
	}

	ticker := time.NewTicker(w.PollInterval)
	defer ticker.Stop()
	w.Log.Info("worker started", "concurrency", w.Concurrency)
	for {
		claimed := w.fill(ctx, jobs)
		if claimed == w.Concurrency {
			continue // a full batch: there is probably more waiting
		}
		select {
		case <-ctx.Done():
			close(jobs)
			wg.Wait()
			w.Log.Info("worker stopped")
			return nil
		case <-ticker.C:
		case <-wake:
		}
	}
}

func (w *Worker) fill(ctx context.Context, jobs chan<- store.Work) int {
	free := cap(jobs) - len(jobs)
	if free <= 0 || ctx.Err() != nil {
		return 0
	}
	work, err := w.Store.ClaimDue(ctx, free, w.Engine.Lease())
	if err != nil {
		if ctx.Err() == nil {
			w.Log.Error("claim due deliveries", "err", err)
		}
		return 0
	}
	for _, job := range work {
		jobs <- job
	}
	return len(work)
}

// listen turns NOTIFY into wake-ups, reconnecting if the connection drops.
func (w *Worker) listen(ctx context.Context, wake chan<- struct{}) {
	for ctx.Err() == nil {
		conn, err := w.Pool.Acquire(ctx)
		if err != nil {
			time.Sleep(time.Second)
			continue
		}
		if _, err := conn.Exec(ctx, "LISTEN "+queue.NotifyChannel); err != nil {
			conn.Release()
			time.Sleep(time.Second)
			continue
		}
		for {
			if _, err := conn.Conn().WaitForNotification(ctx); err != nil {
				break
			}
			select {
			case wake <- struct{}{}:
			default:
			}
		}
		conn.Release()
	}
}
