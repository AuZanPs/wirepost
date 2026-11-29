# Wirepost

Webhooks that arrive. Wirepost is outbound webhook delivery as a service: your product publishes an event once, and Wirepost signs it, fans it out to every subscribed customer endpoint, retries failures with exponential backoff, and keeps a full delivery log you can replay from.

It runs on Google Cloud (Cloud Run, Cloud SQL for Postgres, Pub/Sub), defaults to the Jakarta region (`asia-southeast2`), and the whole stack is defined in Terraform.

## Features

- **Standard Webhooks signing** (`webhook-id`, `webhook-timestamp`, `webhook-signature`), with secret rotation that signs with both secrets for 24 hours. A verifier ships in [`pkg/webhook`](pkg/webhook).
- **Retries** on the schedule immediately, 5s, 5m, 30m, 2h, 5h, 10h, 10h, with jitter and `Retry-After` support. Endpoints that return 410 or fail for 5 days are disabled automatically.
- **Idempotency** through `Idempotency-Key` or `eventId`, enforced by a unique index.
- **Replay**: retry any delivery, or recover every failed delivery to an endpoint since a point in time.
- **Customer portal**: mint a short-lived, app-scoped token and let your customers manage their own endpoints.
- **SSRF protection** on the address actually dialed (private, loopback, link-local and metadata ranges blocked), no redirects followed.
- **Observability**: OpenTelemetry traces and metrics (Cloud Run collector sidecar to Cloud Trace and Cloud Monitoring), JSON logs in Cloud Logging format with trace correlation.
- **Plans and billing** through Dodo Payments (test mode by default), with monthly quotas.

## Architecture

```
            ┌──────────────┐  publish   ┌──────────────┐
 your app ─▶│ wirepost-api │──────────▶ │   Pub/Sub    │
            │  (Cloud Run) │            │ deliveries   │
            └──────┬───────┘            └──────┬───────┘
                   │ tx: message +             │ push (OIDC)
                   │ one delivery per endpoint ▼
            ┌──────▼───────┐  claim    ┌─────────────────────┐   signed POST
            │  Cloud SQL   │◀──────────│ wirepost-dispatcher │──────────────▶ customer
            │  Postgres    │  record   │     (Cloud Run)     │               endpoints
            └──────▲───────┘           └──────────▲──────────┘
                   └── sweep: due retries ────────┘  Cloud Scheduler, every minute
```

Postgres is the source of truth. A delivery is due when its row says so; the queue only makes the first attempt fast. Claims use `UPDATE ... WHERE due` with a lease, so duplicate Pub/Sub messages are harmless, and a crashed worker's lease simply expires. Without Pub/Sub, `wirepost worker` polls with `FOR UPDATE SKIP LOCKED` and wakes on `LISTEN/NOTIFY`, which is how it runs locally and self-hosted.

## Run it locally

Needs Go 1.26, Postgres 16 and pnpm.

```sh
createdb wirepost
pnpm --dir web install && pnpm --dir web build
go run ./cmd/wirepost seed        # prints a secret key
go run ./cmd/wirepost dev         # API, dashboard, worker and sweeper on :8080
go run ./cmd/wirepost echo        # demo receiver on :9000 (?fail=0.3 fails 30%)
```

Or with Docker: `docker compose up --build`, then `docker compose run --rm api seed`.

```sh
curl -X POST localhost:8080/v1/apps -H "Authorization: Bearer $KEY" -d '{"name":"Acme"}'
curl -X POST localhost:8080/v1/apps/$APP/endpoints -H "Authorization: Bearer $KEY" \
  -d '{"url":"http://localhost:9000/hook"}'
curl -X POST localhost:8080/v1/apps/$APP/messages -H "Authorization: Bearer $KEY" \
  -H "Idempotency-Key: inv_42" -d '{"eventType":"invoice.paid","payload":{"amount":1200}}'
```

The API is described in [`api/openapi.yaml`](api/openapi.yaml); the runtime contract (commands, environment, Pub/Sub format) is in [`docs/contract.md`](docs/contract.md).

## Layout

| Path | What |
| --- | --- |
| `cmd/wirepost` | One binary, one subcommand per role |
| `internal/api` | REST API, portal API, billing, dispatcher routes, embedded dashboard |
| `internal/delivery` | Sender, retry engine, SSRF guard, worker, sweeper |
| `internal/store` | Postgres data layer (pgx), tenant-scoped queries |
| `internal/db/migrations` | SQL migrations, applied by `wirepost migrate` |
| `pkg/webhook` | Standard Webhooks sign and verify |
| `web` | React dashboard and marketing site (Vite, Tailwind) |
| `deploy/terraform` | Modules and staging/prod environments for GCP |
| `deploy/otel` | OpenTelemetry collector config for the Cloud Run sidecar |

## Status

Working and tested end to end locally: publishing, fan-out, idempotency, signing, retries to exhaustion, stats, portal tokens and the embedded dashboard shell. The Terraform passes `fmt`, `validate` and tflint against the real provider schemas but has not been applied to a project yet.

Still to do:

- Dashboard pages (overview, apps, endpoints, messages, deliveries, settings) and the customer portal page. The endpoint and delivery screens are built in `web/src/features` and need mounting.
- Docs page, sign-up page and legal pages in the web app.
- GitHub Actions CI and deploy workflows, `golangci-lint` config, k6 load tests and a Makefile.
- Integration tests for the store and API against Postgres.
- A local OpenTelemetry collector and Pub/Sub emulator in `docker-compose.yml`.

## License

All rights reserved.
