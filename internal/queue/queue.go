// Package queue hands delivery IDs to whatever runs the attempts.
//
// Postgres is always the source of truth: a delivery is due when its row says
// so. The queue only makes the first attempt fast and spreads work across
// instances. If a publish is lost, the sweeper finds the row and publishes it
// again, so the queue can be at-least-once and lossy without losing webhooks.
package queue

import (
	"context"
	"encoding/json"
	"fmt"

	"cloud.google.com/go/pubsub/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

// Publisher enqueues deliveries for an attempt.
type Publisher interface {
	Publish(ctx context.Context, deliveryIDs []string) error
	// External reports whether deliveries leave the process through a real
	// queue (so rows should be marked enqueued).
	External() bool
	Close() error
}

// NotifyChannel is the Postgres channel workers LISTEN on.
const NotifyChannel = "wirepost_deliveries"

// Message is the Pub/Sub payload.
type Message struct {
	DeliveryID string `json:"deliveryId"`
}

// PGNotify wakes polling workers with LISTEN/NOTIFY so new deliveries go out
// immediately instead of waiting for the next poll.
type PGNotify struct{ Pool *pgxpool.Pool }

func (p PGNotify) Publish(ctx context.Context, idList []string) error {
	if len(idList) == 0 {
		return nil
	}
	_, err := p.Pool.Exec(ctx, "SELECT pg_notify($1, $2)", NotifyChannel, fmt.Sprint(len(idList)))
	return err
}
func (PGNotify) External() bool { return false }
func (PGNotify) Close() error   { return nil }

// PubSub publishes one message per delivery to a Google Cloud Pub/Sub topic.
type PubSub struct {
	client    *pubsub.Client
	publisher *pubsub.Publisher
}

// NewPubSub connects to the topic. PUBSUB_EMULATOR_HOST is honored by the client.
func NewPubSub(ctx context.Context, project, topic string) (*PubSub, error) {
	client, err := pubsub.NewClient(ctx, project)
	if err != nil {
		return nil, fmt.Errorf("pubsub client: %w", err)
	}
	pub := client.Publisher(topic)
	pub.EnableMessageOrdering = false
	return &PubSub{client: client, publisher: pub}, nil
}

// Publish sends every ID and waits for the server to acknowledge each one.
func (p *PubSub) Publish(ctx context.Context, idList []string) error {
	attrs := map[string]string{}
	otel.GetTextMapPropagator().Inject(ctx, propagation.MapCarrier(attrs))

	results := make([]*pubsub.PublishResult, 0, len(idList))
	for _, id := range idList {
		data, _ := json.Marshal(Message{DeliveryID: id})
		results = append(results, p.publisher.Publish(ctx, &pubsub.Message{Data: data, Attributes: attrs}))
	}
	var firstErr error
	for _, r := range results {
		if _, err := r.Get(ctx); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

func (*PubSub) External() bool { return true }

// Close flushes pending publishes.
func (p *PubSub) Close() error {
	p.publisher.Stop()
	return p.client.Close()
}
