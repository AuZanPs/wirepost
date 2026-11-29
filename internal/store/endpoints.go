package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/AuZanPs/wirepost/internal/ids"
	"github.com/AuZanPs/wirepost/pkg/webhook"
)

// SecretOverlap is how long a rotated-out secret keeps signing.
const SecretOverlap = 24 * time.Hour

// Endpoint is a URL that receives an app's events.
type Endpoint struct {
	ID              string            `json:"id"`
	OrgID           string            `json:"-"`
	AppID           string            `json:"appId"`
	URL             string            `json:"url"`
	Description     string            `json:"description"`
	EventTypes      []string          `json:"eventTypes"`
	RateLimitPerSec *int              `json:"rateLimitPerSec"`
	Headers         map[string]string `json:"headers"`
	Disabled        bool              `json:"disabled"`
	DisabledReason  *string           `json:"disabledReason"`
	FailingSince    *time.Time        `json:"failingSince"`
	CreatedAt       time.Time         `json:"createdAt"`
	UpdatedAt       time.Time         `json:"updatedAt"`

	Secret                  string     `json:"-"`
	PreviousSecret          *string    `json:"-"`
	PreviousSecretExpiresAt *time.Time `json:"-"`
}

// EndpointInput creates or patches an endpoint. Nil fields are left alone.
type EndpointInput struct {
	URL             *string
	Description     *string
	EventTypes      *[]string
	RateLimitPerSec **int
	Headers         map[string]string
	Disabled        *bool
}

const endpointCols = `id, org_id, app_id, url, description, event_types, rate_limit_per_sec, headers,
	disabled, disabled_reason, failing_since, created_at, updated_at,
	secret, previous_secret, previous_secret_expires_at`

func scanEndpoint(row pgx.Row) (Endpoint, error) {
	var (
		e       Endpoint
		headers []byte
	)
	err := row.Scan(&e.ID, &e.OrgID, &e.AppID, &e.URL, &e.Description, &e.EventTypes, &e.RateLimitPerSec,
		&headers, &e.Disabled, &e.DisabledReason, &e.FailingSince, &e.CreatedAt, &e.UpdatedAt,
		&e.Secret, &e.PreviousSecret, &e.PreviousSecretExpiresAt)
	if err != nil {
		return e, err
	}
	e.Headers = map[string]string{}
	_ = json.Unmarshal(headers, &e.Headers)
	if e.EventTypes == nil {
		e.EventTypes = []string{}
	}
	return e, nil
}

// CreateEndpoint adds an endpoint with a fresh signing secret.
func (s *Store) CreateEndpoint(ctx context.Context, orgID, appID string, in EndpointInput) (Endpoint, error) {
	url, desc := "", ""
	if in.URL != nil {
		url = *in.URL
	}
	if in.Description != nil {
		desc = *in.Description
	}
	types := []string{}
	if in.EventTypes != nil {
		types = *in.EventTypes
	}
	var rate *int
	if in.RateLimitPerSec != nil {
		rate = *in.RateLimitPerSec
	}
	disabled := in.Disabled != nil && *in.Disabled
	e, err := scanEndpoint(s.pool.QueryRow(ctx, `INSERT INTO endpoints
		(id, org_id, app_id, url, description, event_types, rate_limit_per_sec, headers, disabled, secret)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING `+endpointCols,
		ids.New(ids.Endpoint), orgID, appID, url, desc, types, rate, jsonMap(in.Headers), disabled, webhook.NewSecret()))
	return e, err
}

// GetEndpoint returns one endpoint of an app.
func (s *Store) GetEndpoint(ctx context.Context, orgID, appID, id string) (Endpoint, error) {
	e, err := scanEndpoint(s.pool.QueryRow(ctx, `SELECT `+endpointCols+` FROM endpoints
		WHERE org_id = $1 AND app_id = $2 AND id = $3`, orgID, appID, id))
	return e, notFound(err)
}

// ListEndpoints lists an app's endpoints, newest first.
func (s *Store) ListEndpoints(ctx context.Context, orgID, appID string, o ListOpts) (Page[Endpoint], error) {
	rows, err := s.pool.Query(ctx, `SELECT `+endpointCols+` FROM endpoints
		WHERE org_id = $1 AND app_id = $2 AND ($3 = '' OR id < $3)
		ORDER BY id DESC LIMIT $4`, orgID, appID, o.Cursor, o.limit()+1)
	if err != nil {
		return Page[Endpoint]{}, err
	}
	var out []Endpoint
	for rows.Next() {
		e, err := scanEndpoint(rows)
		if err != nil {
			return Page[Endpoint]{}, err
		}
		out = append(out, e)
	}
	return page(out, o.limit(), func(e Endpoint) string { return e.ID }), rows.Err()
}

// UpdateEndpoint patches an endpoint. Re-enabling clears the failure state.
func (s *Store) UpdateEndpoint(ctx context.Context, orgID, appID, id string, in EndpointInput) (Endpoint, error) {
	var (
		headers []byte
		types   []string
		setRate bool
		rate    *int
	)
	if in.Headers != nil {
		headers = jsonMap(in.Headers)
	}
	if in.EventTypes != nil {
		types = *in.EventTypes
		if types == nil {
			types = []string{}
		}
	}
	if in.RateLimitPerSec != nil {
		setRate, rate = true, *in.RateLimitPerSec
	}
	e, err := scanEndpoint(s.pool.QueryRow(ctx, `UPDATE endpoints SET
		url = COALESCE($4, url),
		description = COALESCE($5, description),
		event_types = COALESCE($6, event_types),
		rate_limit_per_sec = CASE WHEN $7 THEN $8 ELSE rate_limit_per_sec END,
		headers = COALESCE($9::jsonb, headers),
		disabled = COALESCE($10, disabled),
		disabled_reason = CASE WHEN $10 = false THEN NULL ELSE disabled_reason END,
		failing_since = CASE WHEN $10 = false THEN NULL ELSE failing_since END,
		updated_at = now()
		WHERE org_id = $1 AND app_id = $2 AND id = $3 RETURNING `+endpointCols,
		orgID, appID, id, in.URL, in.Description, types, setRate, rate, headers, in.Disabled))
	return e, notFound(err)
}

// DeleteEndpoint removes an endpoint and its delivery history.
func (s *Store) DeleteEndpoint(ctx context.Context, orgID, appID, id string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM endpoints WHERE org_id = $1 AND app_id = $2 AND id = $3`, orgID, appID, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// RotateSecret issues a new secret; the old one keeps signing for SecretOverlap.
func (s *Store) RotateSecret(ctx context.Context, orgID, appID, id string) (Endpoint, error) {
	e, err := scanEndpoint(s.pool.QueryRow(ctx, `UPDATE endpoints SET
		previous_secret = secret, previous_secret_expires_at = now() + make_interval(secs => $4),
		secret = $5, updated_at = now()
		WHERE org_id = $1 AND app_id = $2 AND id = $3 RETURNING `+endpointCols,
		orgID, appID, id, SecretOverlap.Seconds(), webhook.NewSecret()))
	return e, notFound(err)
}

// ActiveSecrets returns the secrets that should sign a request right now.
func (e Endpoint) ActiveSecrets(now time.Time) []string {
	out := []string{e.Secret}
	if e.PreviousSecret != nil && e.PreviousSecretExpiresAt != nil && now.Before(*e.PreviousSecretExpiresAt) {
		out = append(out, *e.PreviousSecret)
	}
	return out
}
