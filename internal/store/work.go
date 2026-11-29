package store

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/AuZanPs/wirepost/internal/ids"
)

// Work is a claimed delivery with everything needed to send it.
type Work struct {
	DeliveryID string
	OrgID      string
	AppID      string
	MessageID  string
	Attempts   int
	Trigger    string
	CreatedAt  time.Time

	EventType string
	Payload   json.RawMessage
	MessageAt time.Time

	Endpoint Endpoint
}

// dueCondition matches deliveries that are ready to send: pending and due, or
// claimed by a worker whose lease ran out (it crashed or was scaled down).
const dueCondition = `((d.status = 'pending' AND d.next_attempt_at <= now())
	OR (d.status = 'sending' AND d.lease_until < now()))`

const workSelect = `SELECT c.id, c.org_id, c.app_id, c.message_id, c.attempts, c.next_trigger, c.created_at,
	m.event_type, m.payload, m.created_at,
	e.id, e.org_id, e.app_id, e.url, e.description, e.event_types, e.rate_limit_per_sec, e.headers,
	e.disabled, e.disabled_reason, e.failing_since, e.created_at, e.updated_at,
	e.secret, e.previous_secret, e.previous_secret_expires_at
	FROM claimed c
	JOIN messages m ON m.id = c.message_id
	JOIN endpoints e ON e.id = c.endpoint_id`

func scanWork(rows pgx.Rows) ([]Work, error) {
	var out []Work
	for rows.Next() {
		var (
			w       Work
			e       = &w.Endpoint
			headers []byte
		)
		if err := rows.Scan(&w.DeliveryID, &w.OrgID, &w.AppID, &w.MessageID, &w.Attempts, &w.Trigger, &w.CreatedAt,
			&w.EventType, &w.Payload, &w.MessageAt,
			&e.ID, &e.OrgID, &e.AppID, &e.URL, &e.Description, &e.EventTypes, &e.RateLimitPerSec, &headers,
			&e.Disabled, &e.DisabledReason, &e.FailingSince, &e.CreatedAt, &e.UpdatedAt,
			&e.Secret, &e.PreviousSecret, &e.PreviousSecretExpiresAt); err != nil {
			return nil, err
		}
		e.Headers = map[string]string{}
		_ = json.Unmarshal(headers, &e.Headers)
		out = append(out, w)
	}
	return out, rows.Err()
}

// Claim takes one delivery if it is due. It returns ErrNotFound when the
// delivery is not due or another worker holds it, which makes duplicate
// Pub/Sub deliveries harmless.
func (s *Store) Claim(ctx context.Context, id string, lease time.Duration) (Work, error) {
	rows, err := s.pool.Query(ctx, `WITH claimed AS (
		UPDATE deliveries d SET status = 'sending', lease_until = now() + make_interval(secs => $2),
			enqueued_at = NULL, updated_at = now()
		WHERE d.id = $1 AND `+dueCondition+`
		RETURNING d.*)
		`+workSelect, id, lease.Seconds())
	if err != nil {
		return Work{}, err
	}
	work, err := scanWork(rows)
	if err != nil {
		return Work{}, err
	}
	if len(work) == 0 {
		return Work{}, ErrNotFound
	}
	return work[0], nil
}

// ClaimDue takes up to limit due deliveries. SKIP LOCKED lets many workers
// poll the same table without blocking or double-sending.
func (s *Store) ClaimDue(ctx context.Context, limit int, lease time.Duration) ([]Work, error) {
	rows, err := s.pool.Query(ctx, `WITH due AS (
		SELECT d.id FROM deliveries d WHERE `+dueCondition+`
		ORDER BY d.next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED
	), claimed AS (
		UPDATE deliveries d SET status = 'sending', lease_until = now() + make_interval(secs => $2),
			enqueued_at = NULL, updated_at = now()
		FROM due WHERE d.id = due.id
		RETURNING d.*)
		`+workSelect, limit, lease.Seconds())
	if err != nil {
		return nil, err
	}
	return scanWork(rows)
}

// Outcome is what happened on one attempt.
type Outcome struct {
	StatusCode      *int
	DurationMs      int
	ResponseBody    string
	ResponseHeaders map[string]string
	RequestHeaders  map[string]string
	Error           *string
	Succeeded       bool
	// NextAttemptAt is set when another attempt should follow.
	NextAttemptAt *time.Time
	// DisableEndpoint switches the endpoint off (410 Gone, or failing too long).
	DisableEndpoint string
}

// RecordAttempt stores the attempt and moves the delivery to its next state.
func (s *Store) RecordAttempt(ctx context.Context, w Work, o Outcome) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO attempts (id, delivery_id, org_id, attempt_number, status_code,
			duration_ms, response_body, response_headers, request_headers, error, trigger)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
			ids.New(ids.Attempt), w.DeliveryID, w.OrgID, w.Attempts+1, o.StatusCode, o.DurationMs,
			o.ResponseBody, jsonMap(o.ResponseHeaders), jsonMap(o.RequestHeaders), o.Error, w.Trigger)
		if err != nil {
			return err
		}

		status := StatusFailed
		next := time.Now()
		switch {
		case o.Succeeded:
			status = StatusSucceeded
		case o.NextAttemptAt != nil:
			status = StatusPending
			next = *o.NextAttemptAt
		}
		_, err = tx.Exec(ctx, `UPDATE deliveries SET status = $2::delivery_status, attempts = attempts + 1,
			next_attempt_at = $3, lease_until = NULL, last_status_code = $4, last_error = $5,
			last_duration_ms = $6, next_trigger = 'scheduled', updated_at = now(),
			completed_at = CASE WHEN $2 IN ('succeeded', 'failed') THEN now() END
			WHERE id = $1`, w.DeliveryID, status, next, o.StatusCode, o.Error, o.DurationMs)
		if err != nil {
			return err
		}

		if o.Succeeded {
			_, err = tx.Exec(ctx, `UPDATE endpoints SET failing_since = NULL WHERE id = $1 AND failing_since IS NOT NULL`, w.Endpoint.ID)
			return err
		}
		if _, err = tx.Exec(ctx, `UPDATE endpoints SET failing_since = COALESCE(failing_since, now()) WHERE id = $1`, w.Endpoint.ID); err != nil {
			return err
		}
		if o.DisableEndpoint != "" {
			return disableEndpoint(ctx, tx, w.Endpoint.ID, o.DisableEndpoint)
		}
		return nil
	})
}

func disableEndpoint(ctx context.Context, tx pgx.Tx, endpointID, reason string) error {
	if _, err := tx.Exec(ctx, `UPDATE endpoints SET disabled = true, disabled_reason = $2, updated_at = now()
		WHERE id = $1`, endpointID, reason); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE deliveries SET status = 'canceled', lease_until = NULL, updated_at = now(),
		last_error = 'Endpoint disabled: ' || $2
		WHERE endpoint_id = $1 AND status = 'pending'`, endpointID, reason)
	return err
}

// Defer releases a claimed delivery without counting an attempt (rate limited).
func (s *Store) Defer(ctx context.Context, deliveryID string, until time.Time) error {
	_, err := s.pool.Exec(ctx, `UPDATE deliveries SET status = 'pending', next_attempt_at = $2,
		lease_until = NULL, updated_at = now() WHERE id = $1 AND status = 'sending'`, deliveryID, until)
	return err
}

// Cancel ends a claimed delivery whose endpoint is disabled.
func (s *Store) Cancel(ctx context.Context, deliveryID, reason string) error {
	_, err := s.pool.Exec(ctx, `UPDATE deliveries SET status = 'canceled', lease_until = NULL,
		last_error = $2, completed_at = now(), updated_at = now() WHERE id = $1`, deliveryID, reason)
	return err
}

// MarkEnqueued takes up to limit due deliveries that no queue currently holds
// and marks them enqueued, so the caller can publish them. A delivery stuck in
// the queue for over two minutes is taken again.
func (s *Store) MarkEnqueued(ctx context.Context, limit int) ([]string, error) {
	rows, err := s.pool.Query(ctx, `UPDATE deliveries SET enqueued_at = now()
		WHERE id IN (
			SELECT d.id FROM deliveries d WHERE `+dueCondition+`
			AND (d.enqueued_at IS NULL OR d.enqueued_at < now() - interval '2 minutes')
			ORDER BY d.next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED)
		RETURNING id`, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// ClearEnqueued undoes MarkEnqueued for IDs that failed to publish.
func (s *Store) ClearEnqueued(ctx context.Context, idList []string) error {
	_, err := s.pool.Exec(ctx, `UPDATE deliveries SET enqueued_at = NULL WHERE id = ANY($1)`, idList)
	return err
}

// CountDue counts deliveries that are due now (for the backlog gauge).
func (s *Store) CountDue(ctx context.Context) (int64, error) {
	var n int64
	err := s.pool.QueryRow(ctx, `SELECT count(*) FROM deliveries d WHERE `+dueCondition).Scan(&n)
	return n, err
}

// DisableStaleEndpoints switches off endpoints that have failed without a
// single success for the given period and cancels their queued work.
func (s *Store) DisableStaleEndpoints(ctx context.Context, after time.Duration) (int, error) {
	var n int
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT id FROM endpoints
			WHERE NOT disabled AND failing_since < now() - make_interval(secs => $1)`, after.Seconds())
		if err != nil {
			return err
		}
		stale, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		reason := "Failing for " + humanDays(after)
		for _, id := range stale {
			if err := disableEndpoint(ctx, tx, id, reason); err != nil {
				return err
			}
		}
		n = len(stale)
		return nil
	})
	return n, err
}

func humanDays(d time.Duration) string {
	days := int(d.Hours() / 24)
	if days == 1 {
		return "1 day"
	}
	return strconv.Itoa(days) + " days"
}

// Cleanup deletes messages (and, by cascade, deliveries and attempts) older
// than the retention period, in batches so it never holds long locks.
func (s *Store) Cleanup(ctx context.Context, retentionDays, batch int) (int64, error) {
	var total int64
	for i := 0; i < 20; i++ {
		tag, err := s.pool.Exec(ctx, `DELETE FROM messages WHERE id IN (
			SELECT id FROM messages WHERE created_at < now() - make_interval(days => $1) LIMIT $2)`,
			retentionDays, batch)
		if err != nil {
			return total, err
		}
		total += tag.RowsAffected()
		if tag.RowsAffected() < int64(batch) {
			break
		}
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM billing_events WHERE received_at < now() - interval '30 days'`)
	return total, err
}
