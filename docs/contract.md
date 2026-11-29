# Runtime contract (shared by backend, infra and web)

Binary: `wirepost` (Go, `./cmd/wirepost`). One image, one subcommand per role:

| Command | Role | Notes |
| --- | --- | --- |
| `wirepost serve-api` | Public API + embedded dashboard (web/dist) | Cloud Run service `wirepost-api`, public |
| `wirepost serve-dispatcher` | Pub/Sub push target + sweep endpoint | Cloud Run service `wirepost-dispatcher`, internal ingress, auth required |
| `wirepost worker` | Polls Postgres for due deliveries (no Pub/Sub) | local / self-host mode |
| `wirepost dev` | api + worker in one process, postgres queue | local all-in-one |
| `wirepost migrate` | Applies embedded SQL migrations | Cloud Run Job `wirepost-migrate` |
| `wirepost seed` | Creates a demo org, prints a secret key | local only |
| `wirepost echo` | Demo receiver on :9000, `?fail=0.3` fails 30% | local only |

All HTTP servers listen on `$PORT` (default 8080; echo default 9000).

## Environment
| Var | Default | Meaning |
| --- | --- | --- |
| `WIREPOST_ENV` | development | `production` enforces https endpoints, blocks private IPs |
| `DATABASE_URL` | postgres://wirepost:wirepost@localhost:5432/wirepost?sslmode=disable | pgx DSN; on Cloud Run use `host=/cloudsql/<conn>` |
| `WIREPOST_QUEUE` | postgres | `postgres` or `pubsub` |
| `GOOGLE_CLOUD_PROJECT` | | required for pubsub |
| `WIREPOST_PUBSUB_TOPIC` | wirepost-deliveries | |
| `PUBSUB_EMULATOR_HOST` | | local emulator |
| `WIREPOST_PUSH_AUDIENCE` | | dispatcher OIDC audience; empty disables verification (dev only) |
| `WIREPOST_PUSH_SERVICE_ACCOUNT` | | email allowed to call /internal/* |
| `WIREPOST_TOKEN_SECRET` | dev value | HMAC key for portal tokens (>= 32 bytes) |
| `WIREPOST_PUBLIC_URL` | http://localhost:8080 | used in portal links |
| `WIREPOST_ALLOW_PRIVATE_NETWORKS` | true in development | SSRF guard |
| `WIREPOST_RETRY_SCHEDULE` | 0s,5s,5m,30m,2h,5h,10h,10h | delay before each attempt |
| `WIREPOST_RETENTION_DAYS` | 30 | |
| `WIREPOST_WORKER_CONCURRENCY` | 32 | |
| `WIREPOST_REGION` | asia-southeast2 | shown in /v1/me |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | | e.g. `localhost:4317` (gRPC). Empty disables export |
| `OTEL_SERVICE_NAME` | wirepost-<role> | |
| `LOG_LEVEL` | info | JSON logs in Cloud Logging format |

## Pub/Sub
Topic `wirepost-deliveries`, data `{"deliveryId":"dlv_..."}`, attribute `traceparent`.
Push subscription -> `POST <dispatcher>/internal/pubsub/push` with OIDC token.
Dispatcher returns 2xx once the attempt is recorded (webhook failures are rescheduled in Postgres),
5xx only on internal errors. Dead-letter topic `wirepost-deliveries-dlq` after 10 push failures.
Cloud Scheduler calls `POST <dispatcher>/internal/sweep` every minute (OIDC) to re-enqueue due retries
and run retention cleanup.

## Metrics (OpenTelemetry)
- `wirepost.messages.published` counter {app_id? no: org}
- `wirepost.deliveries.attempts` counter {outcome=success|failure|error}
- `wirepost.delivery.duration` histogram ms
- `wirepost.deliveries.due` gauge (sweeper)
- HTTP server metrics via otelhttp
