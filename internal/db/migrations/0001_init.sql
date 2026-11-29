-- Core schema: organizations, keys, applications, endpoints, messages and deliveries.

CREATE TABLE orgs (
    id              text PRIMARY KEY,
    name            text NOT NULL,
    email           text,
    plan            text NOT NULL DEFAULT 'free',
    billing_customer_id      text,
    billing_subscription_id  text,
    billing_status           text,
    billing_period_end       timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE api_keys (
    id            text PRIMARY KEY,
    org_id        text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    name          text NOT NULL,
    prefix        text NOT NULL,
    hash          bytea NOT NULL UNIQUE,
    last_used_at  timestamptz,
    revoked_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_keys_org_idx ON api_keys (org_id);

CREATE TABLE apps (
    id          text PRIMARY KEY,
    org_id      text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    uid         text,
    name        text NOT NULL,
    metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (org_id, uid)
);
CREATE INDEX apps_org_idx ON apps (org_id, id DESC);

CREATE TABLE event_types (
    org_id          text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    name            text NOT NULL,
    description     text NOT NULL DEFAULT '',
    schema_example  jsonb,
    archived        boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, name)
);

CREATE TABLE endpoints (
    id                          text PRIMARY KEY,
    org_id                      text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    app_id                      text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    url                         text NOT NULL,
    description                 text NOT NULL DEFAULT '',
    event_types                 text[] NOT NULL DEFAULT '{}',
    secret                      text NOT NULL,
    previous_secret             text,
    previous_secret_expires_at  timestamptz,
    rate_limit_per_sec          integer,
    headers                     jsonb NOT NULL DEFAULT '{}'::jsonb,
    disabled                    boolean NOT NULL DEFAULT false,
    disabled_reason             text,
    failing_since               timestamptz,
    created_at                  timestamptz NOT NULL DEFAULT now(),
    updated_at                  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX endpoints_app_idx ON endpoints (app_id, id DESC);

CREATE TABLE messages (
    id          text PRIMARY KEY,
    org_id      text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    app_id      text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    event_type  text NOT NULL,
    event_id    text,
    payload     jsonb NOT NULL,
    delivery_count integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (app_id, event_id)
);
CREATE INDEX messages_app_idx ON messages (app_id, id DESC);
CREATE INDEX messages_org_created_idx ON messages (org_id, created_at);
CREATE INDEX messages_created_idx ON messages (created_at);

CREATE TYPE delivery_status AS ENUM ('pending', 'sending', 'succeeded', 'failed', 'canceled');

CREATE TABLE deliveries (
    id               text PRIMARY KEY,
    org_id           text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    app_id           text NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    message_id       text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    endpoint_id      text NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
    status           delivery_status NOT NULL DEFAULT 'pending',
    attempts         integer NOT NULL DEFAULT 0,
    next_attempt_at  timestamptz NOT NULL DEFAULT now(),
    lease_until      timestamptz,
    enqueued_at      timestamptz,
    last_status_code integer,
    last_error       text,
    last_duration_ms integer,
    next_trigger     text NOT NULL DEFAULT 'scheduled',
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    completed_at     timestamptz
);
-- The hot path: find work that is due. Partial so finished rows cost nothing.
CREATE INDEX deliveries_due_idx ON deliveries (next_attempt_at)
    WHERE status IN ('pending', 'sending');
CREATE INDEX deliveries_app_idx ON deliveries (app_id, id DESC);
CREATE INDEX deliveries_endpoint_idx ON deliveries (endpoint_id, id DESC);
CREATE INDEX deliveries_message_idx ON deliveries (message_id);
CREATE INDEX deliveries_org_completed_idx ON deliveries (org_id, completed_at)
    WHERE completed_at IS NOT NULL;

CREATE TABLE attempts (
    id               text PRIMARY KEY,
    delivery_id      text NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    org_id           text NOT NULL,
    attempt_number   integer NOT NULL,
    status_code      integer,
    duration_ms      integer NOT NULL,
    response_body    text NOT NULL DEFAULT '',
    response_headers jsonb NOT NULL DEFAULT '{}'::jsonb,
    request_headers  jsonb NOT NULL DEFAULT '{}'::jsonb,
    error            text,
    trigger          text NOT NULL DEFAULT 'scheduled',
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attempts_delivery_idx ON attempts (delivery_id, attempt_number);
CREATE INDEX attempts_org_created_idx ON attempts (org_id, created_at);

-- Billing webhooks we have already processed (idempotency for the provider's retries).
CREATE TABLE billing_events (
    id          text PRIMARY KEY,
    type        text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);
