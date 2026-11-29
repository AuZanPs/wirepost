package store

import (
	"context"
	"fmt"
	"time"
)

// Windows maps the API's window names to a span and a chart bucket size.
var Windows = map[string]struct {
	Span, Bucket time.Duration
}{
	"1h":  {time.Hour, 5 * time.Minute},
	"24h": {24 * time.Hour, time.Hour},
	"7d":  {7 * 24 * time.Hour, 6 * time.Hour},
	"30d": {30 * 24 * time.Hour, 24 * time.Hour},
}

// Stats summarizes delivery health over a window.
type Stats struct {
	Window string `json:"window"`
	Totals struct {
		Messages   int `json:"messages"`
		Deliveries int `json:"deliveries"`
		Succeeded  int `json:"succeeded"`
		Failed     int `json:"failed"`
		Pending    int `json:"pending"`
	} `json:"totals"`
	SuccessRate float64 `json:"successRate"`
	LatencyMs   struct {
		P50 float64 `json:"p50"`
		P95 float64 `json:"p95"`
		P99 float64 `json:"p99"`
	} `json:"latencyMs"`
	Series              []StatsBucket    `json:"series"`
	TopFailingEndpoints []FailingSummary `json:"topFailingEndpoints"`
}

// StatsBucket is one bar of the chart.
type StatsBucket struct {
	Bucket    time.Time `json:"bucket"`
	Succeeded int       `json:"succeeded"`
	Failed    int       `json:"failed"`
	Attempts  int       `json:"attempts"`
}

// FailingSummary is an endpoint with failed deliveries in the window.
type FailingSummary struct {
	EndpointID string `json:"endpointId"`
	AppID      string `json:"appId"`
	URL        string `json:"url"`
	Failed     int    `json:"failed"`
}

// StatsFilter scopes stats to an app or an endpoint (both optional).
type StatsFilter struct {
	AppID      string
	EndpointID string
}

// Stats computes the dashboard numbers. Every query is bounded by org and time
// and served by the (org_id, created_at) indexes.
func (s *Store) Stats(ctx context.Context, orgID, window string, f StatsFilter) (Stats, error) {
	w, ok := Windows[window]
	if !ok {
		return Stats{}, fmt.Errorf("unknown window %q", window)
	}
	var st Stats
	st.Window = window
	since := time.Now().Add(-w.Span)

	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM messages
		WHERE org_id = $1 AND created_at >= $2 AND ($3 = '' OR app_id = $3)
		AND ($4 = '' OR id IN (SELECT message_id FROM deliveries WHERE endpoint_id = $4))`,
		orgID, since, f.AppID, f.EndpointID).Scan(&st.Totals.Messages); err != nil {
		return st, err
	}

	if err := s.pool.QueryRow(ctx, `SELECT count(*),
		count(*) FILTER (WHERE status = 'succeeded'),
		count(*) FILTER (WHERE status IN ('failed', 'canceled')),
		count(*) FILTER (WHERE status IN ('pending', 'sending'))
		FROM deliveries WHERE org_id = $1 AND created_at >= $2
		AND ($3 = '' OR app_id = $3) AND ($4 = '' OR endpoint_id = $4)`,
		orgID, since, f.AppID, f.EndpointID).
		Scan(&st.Totals.Deliveries, &st.Totals.Succeeded, &st.Totals.Failed, &st.Totals.Pending); err != nil {
		return st, err
	}
	if done := st.Totals.Succeeded + st.Totals.Failed; done > 0 {
		st.SuccessRate = float64(st.Totals.Succeeded) / float64(done)
	}

	if err := s.pool.QueryRow(ctx, `SELECT
		COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY a.duration_ms), 0),
		COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY a.duration_ms), 0),
		COALESCE(percentile_cont(0.99) WITHIN GROUP (ORDER BY a.duration_ms), 0)
		FROM attempts a JOIN deliveries d ON d.id = a.delivery_id
		WHERE a.org_id = $1 AND a.created_at >= $2 AND a.status_code BETWEEN 200 AND 299
		AND ($3 = '' OR d.app_id = $3) AND ($4 = '' OR d.endpoint_id = $4)`,
		orgID, since, f.AppID, f.EndpointID).
		Scan(&st.LatencyMs.P50, &st.LatencyMs.P95, &st.LatencyMs.P99); err != nil {
		return st, err
	}

	rows, err := s.pool.Query(ctx, `WITH buckets AS (
		SELECT generate_series(date_bin($3::interval, $2::timestamptz, 'epoch'::timestamptz),
			now(), $3::interval) AS bucket
	), att AS (
		SELECT date_bin($3::interval, a.created_at, 'epoch'::timestamptz) AS bucket,
			count(*) AS attempts,
			count(*) FILTER (WHERE a.status_code BETWEEN 200 AND 299) AS ok,
			count(*) FILTER (WHERE a.status_code IS NULL OR a.status_code NOT BETWEEN 200 AND 299) AS bad
		FROM attempts a JOIN deliveries d ON d.id = a.delivery_id
		WHERE a.org_id = $1 AND a.created_at >= $2
		AND ($4 = '' OR d.app_id = $4) AND ($5 = '' OR d.endpoint_id = $5)
		GROUP BY 1
	)
	SELECT b.bucket, COALESCE(att.ok, 0), COALESCE(att.bad, 0), COALESCE(att.attempts, 0)
	FROM buckets b LEFT JOIN att ON att.bucket = b.bucket ORDER BY b.bucket`,
		orgID, since, fmt.Sprintf("%d seconds", int(w.Bucket.Seconds())), f.AppID, f.EndpointID)
	if err != nil {
		return st, err
	}
	st.Series = []StatsBucket{}
	for rows.Next() {
		var b StatsBucket
		if err := rows.Scan(&b.Bucket, &b.Succeeded, &b.Failed, &b.Attempts); err != nil {
			return st, err
		}
		st.Series = append(st.Series, b)
	}
	if err := rows.Err(); err != nil {
		return st, err
	}

	rows, err = s.pool.Query(ctx, `SELECT d.endpoint_id, d.app_id, e.url, count(*)
		FROM deliveries d JOIN endpoints e ON e.id = d.endpoint_id
		WHERE d.org_id = $1 AND d.created_at >= $2 AND d.status = 'failed'
		AND ($3 = '' OR d.app_id = $3) AND ($4 = '' OR d.endpoint_id = $4)
		GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 5`, orgID, since, f.AppID, f.EndpointID)
	if err != nil {
		return st, err
	}
	st.TopFailingEndpoints = []FailingSummary{}
	for rows.Next() {
		var fs FailingSummary
		if err := rows.Scan(&fs.EndpointID, &fs.AppID, &fs.URL, &fs.Failed); err != nil {
			return st, err
		}
		st.TopFailingEndpoints = append(st.TopFailingEndpoints, fs)
	}
	return st, rows.Err()
}
