package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/AuZanPs/wirepost/internal/ids"
)

// Message is one published event.
type Message struct {
	ID            string          `json:"id"`
	OrgID         string          `json:"-"`
	AppID         string          `json:"appId"`
	EventType     string          `json:"eventType"`
	EventID       *string         `json:"eventId"`
	Payload       json.RawMessage `json:"payload"`
	DeliveryCount int             `json:"deliveryCount"`
	CreatedAt     time.Time       `json:"createdAt"`
}

// PublishInput describes a message to fan out.
type PublishInput struct {
	OrgID     string
	AppID     string
	EventType string
	EventID   string // dedup key; empty means none
	Payload   json.RawMessage
	// OnlyEndpointID targets one endpoint regardless of its filter (test sends).
	OnlyEndpointID string
	// MarkEnqueued is set when the caller will publish the deliveries to a queue
	// right after commit, so the sweeper doesn't enqueue them a second time.
	MarkEnqueued bool
}

// PublishResult is what Publish created (or found, for duplicates).
type PublishResult struct {
	Message     Message
	DeliveryIDs []string
	Duplicate   bool
}

const messageCols = `id, org_id, app_id, event_type, event_id, payload, delivery_count, created_at`

func scanMessage(row pgx.Row) (Message, error) {
	var m Message
	err := row.Scan(&m.ID, &m.OrgID, &m.AppID, &m.EventType, &m.EventID, &m.Payload, &m.DeliveryCount, &m.CreatedAt)
	return m, err
}

// Publish stores a message and one delivery per subscribed endpoint in a
// single transaction, so a message is never accepted without its deliveries.
func (s *Store) Publish(ctx context.Context, in PublishInput) (PublishResult, error) {
	var res PublishResult
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var eventID *string
		if in.EventID != "" {
			eventID = &in.EventID
		}
		m, err := scanMessage(tx.QueryRow(ctx, `INSERT INTO messages (id, org_id, app_id, event_type, event_id, payload)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (app_id, event_id) DO NOTHING
			RETURNING `+messageCols,
			ids.New(ids.Message), in.OrgID, in.AppID, in.EventType, eventID, []byte(in.Payload)))
		if err == pgx.ErrNoRows {
			existing, err := scanMessage(tx.QueryRow(ctx, `SELECT `+messageCols+` FROM messages
				WHERE app_id = $1 AND event_id = $2`, in.AppID, in.EventID))
			if err != nil {
				return err
			}
			res = PublishResult{Message: existing, Duplicate: true}
			return nil
		}
		if err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `SELECT id FROM endpoints
			WHERE app_id = $1 AND org_id = $2
			AND CASE WHEN $4 <> '' THEN id = $4
				ELSE NOT disabled AND (cardinality(event_types) = 0 OR $3 = ANY(event_types)) END
			ORDER BY id`, in.AppID, in.OrgID, in.EventType, in.OnlyEndpointID)
		if err != nil {
			return err
		}
		endpointIDs, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}

		deliveryIDs := make([]string, len(endpointIDs))
		for i := range endpointIDs {
			deliveryIDs[i] = ids.New(ids.Delivery)
		}
		if len(endpointIDs) > 0 {
			_, err = tx.Exec(ctx, `INSERT INTO deliveries (id, org_id, app_id, message_id, endpoint_id, enqueued_at)
				SELECT d, $1, $2, $3, e, CASE WHEN $6 THEN now() END
				FROM unnest($4::text[], $5::text[]) AS t(d, e)`,
				in.OrgID, in.AppID, m.ID, deliveryIDs, endpointIDs, in.MarkEnqueued)
			if err != nil {
				return err
			}
			if _, err = tx.Exec(ctx, `UPDATE messages SET delivery_count = $2 WHERE id = $1`, m.ID, len(endpointIDs)); err != nil {
				return err
			}
			m.DeliveryCount = len(endpointIDs)
		}
		res = PublishResult{Message: m, DeliveryIDs: deliveryIDs}
		return nil
	})
	return res, err
}

// MessageFilter narrows ListMessages.
type MessageFilter struct {
	ListOpts
	EventType string
}

// ListMessages lists an app's messages, newest first.
func (s *Store) ListMessages(ctx context.Context, orgID, appID string, f MessageFilter) (Page[Message], error) {
	rows, err := s.pool.Query(ctx, `SELECT `+messageCols+` FROM messages
		WHERE org_id = $1 AND app_id = $2 AND ($3 = '' OR id < $3) AND ($4 = '' OR event_type = $4)
		ORDER BY id DESC LIMIT $5`, orgID, appID, f.Cursor, f.EventType, f.limit()+1)
	if err != nil {
		return Page[Message]{}, err
	}
	var out []Message
	for rows.Next() {
		m, err := scanMessage(rows)
		if err != nil {
			return Page[Message]{}, err
		}
		out = append(out, m)
	}
	return page(out, f.limit(), func(m Message) string { return m.ID }), rows.Err()
}

// GetMessage returns one message.
func (s *Store) GetMessage(ctx context.Context, orgID, appID, id string) (Message, error) {
	m, err := scanMessage(s.pool.QueryRow(ctx, `SELECT `+messageCols+` FROM messages
		WHERE org_id = $1 AND app_id = $2 AND id = $3`, orgID, appID, id))
	return m, notFound(err)
}
