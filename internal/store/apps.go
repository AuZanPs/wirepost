package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/AuZanPs/wirepost/internal/ids"
)

// App is one of the organization's own customers.
type App struct {
	ID            string            `json:"id"`
	OrgID         string            `json:"-"`
	UID           *string           `json:"uid"`
	Name          string            `json:"name"`
	Metadata      map[string]string `json:"metadata"`
	EndpointCount int               `json:"endpointCount"`
	CreatedAt     time.Time         `json:"createdAt"`
	UpdatedAt     time.Time         `json:"updatedAt"`
}

// AppInput creates or patches an App. Nil fields are left alone on update.
type AppInput struct {
	Name     *string
	UID      *string
	Metadata map[string]string
}

const appCols = `a.id, a.org_id, a.uid, a.name, a.metadata, a.created_at, a.updated_at,
	(SELECT count(*) FROM endpoints e WHERE e.app_id = a.id)`

func scanApp(row pgx.Row) (App, error) {
	var (
		a    App
		meta []byte
	)
	if err := row.Scan(&a.ID, &a.OrgID, &a.UID, &a.Name, &meta, &a.CreatedAt, &a.UpdatedAt, &a.EndpointCount); err != nil {
		return a, err
	}
	a.Metadata = map[string]string{}
	_ = json.Unmarshal(meta, &a.Metadata)
	return a, nil
}

// CreateApp inserts an application.
func (s *Store) CreateApp(ctx context.Context, orgID string, in AppInput) (App, error) {
	name := ""
	if in.Name != nil {
		name = *in.Name
	}
	row := s.pool.QueryRow(ctx, `WITH a AS (
		INSERT INTO apps (id, org_id, uid, name, metadata) VALUES ($1, $2, $3, $4, $5)
		RETURNING *) SELECT `+appCols+` FROM a`,
		ids.New(ids.App), orgID, in.UID, name, jsonMap(in.Metadata))
	a, err := scanApp(row)
	if isUniqueViolation(err) {
		return a, ErrConflict
	}
	return a, err
}

// GetApp finds an app by its ID or by the organization's own uid.
func (s *Store) GetApp(ctx context.Context, orgID, idOrUID string) (App, error) {
	a, err := scanApp(s.pool.QueryRow(ctx, `SELECT `+appCols+` FROM apps a
		WHERE a.org_id = $1 AND (a.id = $2 OR a.uid = $2)`, orgID, idOrUID))
	return a, notFound(err)
}

// ListApps lists applications, newest first.
func (s *Store) ListApps(ctx context.Context, orgID string, o ListOpts) (Page[App], error) {
	rows, err := s.pool.Query(ctx, `SELECT `+appCols+` FROM apps a
		WHERE a.org_id = $1 AND ($2 = '' OR a.id < $2)
		ORDER BY a.id DESC LIMIT $3`, orgID, o.Cursor, o.limit()+1)
	if err != nil {
		return Page[App]{}, err
	}
	var out []App
	for rows.Next() {
		a, err := scanApp(rows)
		if err != nil {
			return Page[App]{}, err
		}
		out = append(out, a)
	}
	return page(out, o.limit(), func(a App) string { return a.ID }), rows.Err()
}

// UpdateApp patches an application.
func (s *Store) UpdateApp(ctx context.Context, orgID, id string, in AppInput) (App, error) {
	var meta []byte
	if in.Metadata != nil {
		meta = jsonMap(in.Metadata)
	}
	row := s.pool.QueryRow(ctx, `WITH a AS (
		UPDATE apps SET name = COALESCE($3, name), uid = COALESCE($4, uid),
			metadata = COALESCE($5::jsonb, metadata), updated_at = now()
		WHERE org_id = $1 AND (id = $2 OR uid = $2) RETURNING *)
		SELECT `+appCols+` FROM a`, orgID, id, in.Name, in.UID, meta)
	a, err := scanApp(row)
	if isUniqueViolation(err) {
		return a, ErrConflict
	}
	return a, notFound(err)
}

// DeleteApp removes an application and, by cascade, everything under it.
func (s *Store) DeleteApp(ctx context.Context, orgID, id string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM apps WHERE org_id = $1 AND (id = $2 OR uid = $2)`, orgID, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// EventType is a kind of event the organization sends.
type EventType struct {
	Name          string          `json:"name"`
	Description   string          `json:"description"`
	SchemaExample json.RawMessage `json:"schemaExample"`
	Archived      bool            `json:"archived"`
	CreatedAt     time.Time       `json:"createdAt"`
}

// UpsertEventType creates an event type or updates its description and example.
func (s *Store) UpsertEventType(ctx context.Context, orgID string, et EventType) (EventType, error) {
	var example []byte
	if len(et.SchemaExample) > 0 {
		example = et.SchemaExample
	}
	var out EventType
	err := s.pool.QueryRow(ctx, `INSERT INTO event_types (org_id, name, description, schema_example)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (org_id, name) DO UPDATE SET description = EXCLUDED.description,
			schema_example = EXCLUDED.schema_example, archived = false
		RETURNING name, description, schema_example, archived, created_at`,
		orgID, et.Name, et.Description, example).
		Scan(&out.Name, &out.Description, &out.SchemaExample, &out.Archived, &out.CreatedAt)
	return out, err
}

// ListEventTypes returns event types sorted by name.
func (s *Store) ListEventTypes(ctx context.Context, orgID string, includeArchived bool) ([]EventType, error) {
	rows, err := s.pool.Query(ctx, `SELECT name, description, schema_example, archived, created_at
		FROM event_types WHERE org_id = $1 AND ($2 OR NOT archived) ORDER BY name`, orgID, includeArchived)
	if err != nil {
		return nil, err
	}
	out := []EventType{}
	for rows.Next() {
		var et EventType
		if err := rows.Scan(&et.Name, &et.Description, &et.SchemaExample, &et.Archived, &et.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, et)
	}
	return out, rows.Err()
}

// ArchiveEventType hides an event type from new subscriptions.
func (s *Store) ArchiveEventType(ctx context.Context, orgID, name string) error {
	tag, err := s.pool.Exec(ctx, `UPDATE event_types SET archived = true WHERE org_id = $1 AND name = $2`, orgID, name)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}
