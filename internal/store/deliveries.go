package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
)

// Delivery statuses.
const (
	StatusPending   = "pending"
	StatusSending   = "sending"
	StatusSucceeded = "succeeded"
	StatusFailed    = "failed"
	StatusCanceled  = "canceled"
)

// Delivery is one message going to one endpoint.
type Delivery struct {
	ID             string     `json:"id"`
	OrgID          string     `json:"-"`
	AppID          string     `json:"appId"`
	MessageID      string     `json:"messageId"`
	EndpointID     string     `json:"endpointId"`
	EndpointURL    string     `json:"endpointUrl"`
	EventType      string     `json:"eventType"`
	Status         string     `json:"status"`
	Attempts       int        `json:"attempts"`
	NextAttemptAt  *time.Time `json:"nextAttemptAt"`
	LastStatusCode *int       `json:"lastStatusCode"`
	LastError      *string    `json:"lastError"`
	CreatedAt      time.Time  `json:"createdAt"`
	UpdatedAt      time.Time  `json:"updatedAt"`
}

// Attempt is one HTTP request for a delivery.
type Attempt struct {
	ID              string            `json:"id"`
	AttemptNumber   int               `json:"attemptNumber"`
	StatusCode      *int              `json:"statusCode"`
	DurationMs      int               `json:"durationMs"`
	ResponseBody    string            `json:"responseBody"`
	ResponseHeaders map[string]string `json:"responseHeaders"`
	RequestHeaders  map[string]string `json:"-"`
	Error           *string           `json:"error"`
	Trigger         string            `json:"trigger"`
	CreatedAt       time.Time         `json:"createdAt"`
}

// DeliveryDetail adds the payload and attempt log.
type DeliveryDetail struct {
	Delivery
	Payload        json.RawMessage   `json:"payload"`
	RequestHeaders map[string]string `json:"requestHeaders"`
	AttemptLog     []Attempt         `json:"attemptLog"`
}

const deliveryCols = `d.id, d.org_id, d.app_id, d.message_id, d.endpoint_id, e.url, m.event_type,
	d.status::text, d.attempts, d.next_attempt_at, d.last_status_code, d.last_error, d.created_at, d.updated_at`

const deliveryJoins = `FROM deliveries d
	JOIN endpoints e ON e.id = d.endpoint_id
	JOIN messages m ON m.id = d.message_id`

func scanDelivery(row pgx.Row) (Delivery, error) {
	var (
		d    Delivery
		next time.Time
	)
	err := row.Scan(&d.ID, &d.OrgID, &d.AppID, &d.MessageID, &d.EndpointID, &d.EndpointURL, &d.EventType,
		&d.Status, &d.Attempts, &next, &d.LastStatusCode, &d.LastError, &d.CreatedAt, &d.UpdatedAt)
	if err != nil {
		return d, err
	}
	if d.Status == StatusPending || d.Status == StatusSending {
		d.NextAttemptAt = timePtr(&next)
	}
	return d, nil
}

// DeliveryFilter narrows ListDeliveries.
type DeliveryFilter struct {
	ListOpts
	AppID      string
	MessageID  string
	EndpointID string
	Status     string
}

// ListDeliveries lists deliveries, newest first.
func (s *Store) ListDeliveries(ctx context.Context, orgID string, f DeliveryFilter) (Page[Delivery], error) {
	limit := f.limit()
	if f.MessageID != "" {
		limit = 100
	}
	rows, err := s.pool.Query(ctx, `SELECT `+deliveryCols+` `+deliveryJoins+`
		WHERE d.org_id = $1
		AND ($2 = '' OR d.app_id = $2)
		AND ($3 = '' OR d.message_id = $3)
		AND ($4 = '' OR d.endpoint_id = $4)
		AND ($5 = '' OR d.status::text = $5)
		AND ($6 = '' OR d.id < $6)
		ORDER BY d.id DESC LIMIT $7`,
		orgID, f.AppID, f.MessageID, f.EndpointID, f.Status, f.Cursor, limit+1)
	if err != nil {
		return Page[Delivery]{}, err
	}
	var out []Delivery
	for rows.Next() {
		d, err := scanDelivery(rows)
		if err != nil {
			return Page[Delivery]{}, err
		}
		out = append(out, d)
	}
	return page(out, limit, func(d Delivery) string { return d.ID }), rows.Err()
}

// GetDelivery returns a delivery with payload and attempts. appID may be empty.
func (s *Store) GetDelivery(ctx context.Context, orgID, appID, id string) (DeliveryDetail, error) {
	var dd DeliveryDetail
	row := s.pool.QueryRow(ctx, `SELECT `+deliveryCols+`, m.payload `+deliveryJoins+`
		WHERE d.org_id = $1 AND d.id = $2 AND ($3 = '' OR d.app_id = $3)`, orgID, id, appID)
	var next time.Time
	err := row.Scan(&dd.ID, &dd.OrgID, &dd.AppID, &dd.MessageID, &dd.EndpointID, &dd.EndpointURL, &dd.EventType,
		&dd.Status, &dd.Attempts, &next, &dd.LastStatusCode, &dd.LastError, &dd.CreatedAt, &dd.UpdatedAt, &dd.Payload)
	if err != nil {
		return dd, notFound(err)
	}
	if dd.Status == StatusPending || dd.Status == StatusSending {
		dd.NextAttemptAt = timePtr(&next)
	}

	rows, err := s.pool.Query(ctx, `SELECT id, attempt_number, status_code, duration_ms, response_body,
		response_headers, request_headers, error, trigger, created_at
		FROM attempts WHERE delivery_id = $1 ORDER BY attempt_number`, id)
	if err != nil {
		return dd, err
	}
	dd.AttemptLog = []Attempt{}
	for rows.Next() {
		var (
			a          Attempt
			resH, reqH []byte
		)
		if err := rows.Scan(&a.ID, &a.AttemptNumber, &a.StatusCode, &a.DurationMs, &a.ResponseBody,
			&resH, &reqH, &a.Error, &a.Trigger, &a.CreatedAt); err != nil {
			return dd, err
		}
		_ = json.Unmarshal(resH, &a.ResponseHeaders)
		_ = json.Unmarshal(reqH, &a.RequestHeaders)
		dd.AttemptLog = append(dd.AttemptLog, a)
	}
	if n := len(dd.AttemptLog); n > 0 {
		dd.RequestHeaders = dd.AttemptLog[n-1].RequestHeaders
	}
	return dd, rows.Err()
}

// RetryNow puts a delivery back in the queue for an immediate manual attempt.
// Succeeded deliveries can be resent too; that is what "replay" means.
func (s *Store) RetryNow(ctx context.Context, orgID, appID, id string) (Delivery, error) {
	tag, err := s.pool.Exec(ctx, `UPDATE deliveries SET status = 'pending', next_attempt_at = now(),
		lease_until = NULL, enqueued_at = NULL, completed_at = NULL, updated_at = now(), next_trigger = 'manual'
		WHERE org_id = $1 AND id = $2 AND ($3 = '' OR app_id = $3) AND status <> 'sending'`, orgID, id, appID)
	if err != nil {
		return Delivery{}, err
	}
	if tag.RowsAffected() == 0 {
		var status string
		err := s.pool.QueryRow(ctx, `SELECT status::text FROM deliveries WHERE org_id = $1 AND id = $2 AND ($3 = '' OR app_id = $3)`,
			orgID, id, appID).Scan(&status)
		if err != nil {
			return Delivery{}, notFound(err)
		}
		return Delivery{}, ErrConflict // in flight right now
	}
	d, err := scanDelivery(s.pool.QueryRow(ctx, `SELECT `+deliveryCols+` `+deliveryJoins+` WHERE d.id = $1`, id))
	return d, notFound(err)
}

// Recover re-queues an endpoint's failed deliveries created since a time.
func (s *Store) Recover(ctx context.Context, orgID, endpointID string, since time.Time) ([]string, error) {
	rows, err := s.pool.Query(ctx, `UPDATE deliveries SET status = 'pending', next_attempt_at = now(),
		lease_until = NULL, enqueued_at = NULL, completed_at = NULL, updated_at = now(), next_trigger = 'recover'
		WHERE org_id = $1 AND endpoint_id = $2 AND status IN ('failed', 'canceled') AND created_at >= $3
		RETURNING id`, orgID, endpointID, since)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
