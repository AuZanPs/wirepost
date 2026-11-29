package telemetry

import (
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/metric"
)

// Metrics are the product-level instruments. Create once per process.
type Metrics struct {
	MessagesPublished metric.Int64Counter
	Attempts          metric.Int64Counter
	DeliveryDuration  metric.Float64Histogram
	DueDeliveries     metric.Int64Gauge
	EndToEndLatency   metric.Float64Histogram
}

// NewMetrics registers the instruments on the global meter provider.
func NewMetrics() (*Metrics, error) {
	m := otel.Meter(Tracer)
	var (
		out Metrics
		err error
	)
	if out.MessagesPublished, err = m.Int64Counter("wirepost.messages.published",
		metric.WithDescription("Messages accepted by the API")); err != nil {
		return nil, err
	}
	if out.Attempts, err = m.Int64Counter("wirepost.deliveries.attempts",
		metric.WithDescription("Delivery attempts by outcome")); err != nil {
		return nil, err
	}
	if out.DeliveryDuration, err = m.Float64Histogram("wirepost.delivery.duration",
		metric.WithUnit("ms"),
		metric.WithDescription("Time for the receiving endpoint to answer"),
		metric.WithExplicitBucketBoundaries(10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 15000)); err != nil {
		return nil, err
	}
	if out.DueDeliveries, err = m.Int64Gauge("wirepost.deliveries.due",
		metric.WithDescription("Deliveries due but not yet attempted, seen by the sweeper")); err != nil {
		return nil, err
	}
	if out.EndToEndLatency, err = m.Float64Histogram("wirepost.delivery.end_to_end",
		metric.WithUnit("ms"),
		metric.WithDescription("Time from publish to first successful delivery"),
		metric.WithExplicitBucketBoundaries(50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000)); err != nil {
		return nil, err
	}
	return &out, nil
}
