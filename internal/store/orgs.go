package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/AuZanPs/wirepost/internal/auth"
	"github.com/AuZanPs/wirepost/internal/ids"
)

// Plan quotas: messages accepted per calendar month.
var PlanQuota = map[string]int{
	"free":       50_000,
	"starter":    500_000,
	"growth":     5_000_000,
	"enterprise": 0, // unlimited
}

// Org is a customer of Wirepost.
type Org struct {
	ID                    string     `json:"id"`
	Name                  string     `json:"name"`
	Email                 *string    `json:"email,omitempty"`
	Plan                  string     `json:"plan"`
	BillingCustomerID     *string    `json:"-"`
	BillingSubscriptionID *string    `json:"-"`
	BillingStatus         *string    `json:"-"`
	BillingPeriodEnd      *time.Time `json:"-"`
	CreatedAt             time.Time  `json:"createdAt"`
}

// APIKey is a stored secret key (never the key itself).
type APIKey struct {
	ID         string     `json:"id"`
	OrgID      string     `json:"-"`
	Name       string     `json:"name"`
	Prefix     string     `json:"prefix"`
	LastUsedAt *time.Time `json:"lastUsedAt,omitempty"`
}

const orgCols = `o.id, o.name, o.email, o.plan, o.billing_customer_id, o.billing_subscription_id,
	o.billing_status, o.billing_period_end, o.created_at`

func scanOrg(row pgx.Row, extra ...any) (Org, error) {
	var o Org
	dest := append([]any{&o.ID, &o.Name, &o.Email, &o.Plan, &o.BillingCustomerID, &o.BillingSubscriptionID,
		&o.BillingStatus, &o.BillingPeriodEnd, &o.CreatedAt}, extra...)
	err := row.Scan(dest...)
	return o, err
}

// CreateOrg creates an organization with its first secret key and returns the
// plaintext key. It is the only time the key is visible.
func (s *Store) CreateOrg(ctx context.Context, name, email string) (Org, string, error) {
	var (
		org Org
		key string
	)
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var emailArg *string
		if email != "" {
			emailArg = &email
		}
		row := tx.QueryRow(ctx, `INSERT INTO orgs AS o (id, name, email) VALUES ($1, $2, $3) RETURNING `+orgCols,
			ids.New(ids.Org), name, emailArg)
		var err error
		if org, err = scanOrg(row); err != nil {
			return err
		}
		k, prefix, hash := auth.NewSecretKey()
		key = k
		_, err = tx.Exec(ctx, `INSERT INTO api_keys (id, org_id, name, prefix, hash) VALUES ($1, $2, 'Default', $3, $4)`,
			ids.New(ids.APIKey), org.ID, prefix, hash)
		return err
	})
	return org, key, err
}

// Authenticate resolves a secret key hash to its organization.
func (s *Store) Authenticate(ctx context.Context, hash []byte) (Org, APIKey, error) {
	var k APIKey
	row := s.pool.QueryRow(ctx, `SELECT `+orgCols+`, k.id, k.name, k.prefix, k.last_used_at
		FROM api_keys k JOIN orgs o ON o.id = k.org_id
		WHERE k.hash = $1 AND k.revoked_at IS NULL`, hash)
	org, err := scanOrg(row, &k.ID, &k.Name, &k.Prefix, &k.LastUsedAt)
	if err != nil {
		return Org{}, APIKey{}, notFound(err)
	}
	k.OrgID = org.ID
	return org, k, nil
}

// TouchKey records key usage, at most once a minute per key.
func (s *Store) TouchKey(ctx context.Context, keyID string) error {
	_, err := s.pool.Exec(ctx, `UPDATE api_keys SET last_used_at = now()
		WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`, keyID)
	return err
}

// GetOrg returns one organization.
func (s *Store) GetOrg(ctx context.Context, id string) (Org, error) {
	org, err := scanOrg(s.pool.QueryRow(ctx, `SELECT `+orgCols+` FROM orgs o WHERE o.id = $1`, id))
	return org, notFound(err)
}

// MessagesThisMonth counts messages accepted since the first of the month (UTC).
func (s *Store) MessagesThisMonth(ctx context.Context, orgID string) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT count(*) FROM messages
		WHERE org_id = $1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
		orgID).Scan(&n)
	return n, err
}

// BillingUpdate is what a payment webhook changes on an organization.
type BillingUpdate struct {
	Plan           string
	CustomerID     string
	SubscriptionID string
	Status         string
	PeriodEnd      *time.Time
}

// UpdateBilling applies a billing change.
func (s *Store) UpdateBilling(ctx context.Context, orgID string, u BillingUpdate) error {
	tag, err := s.pool.Exec(ctx, `UPDATE orgs SET
		plan = COALESCE(NULLIF($2, ''), plan),
		billing_customer_id = COALESCE(NULLIF($3, ''), billing_customer_id),
		billing_subscription_id = COALESCE(NULLIF($4, ''), billing_subscription_id),
		billing_status = COALESCE(NULLIF($5, ''), billing_status),
		billing_period_end = COALESCE($6, billing_period_end)
		WHERE id = $1`, orgID, u.Plan, u.CustomerID, u.SubscriptionID, u.Status, u.PeriodEnd)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// FirstSeenBillingEvent records a provider event ID and reports whether it is new.
func (s *Store) FirstSeenBillingEvent(ctx context.Context, id, typ string) (bool, error) {
	tag, err := s.pool.Exec(ctx, `INSERT INTO billing_events (id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING`, id, typ)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}
