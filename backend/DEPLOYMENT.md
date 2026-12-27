# Tomato Live backend deployment runbook (Render)

This runbook describes the processes present in this repository. It does not
claim that the workers start automatically or that a given Render plan supports
a particular workload.

## Render services

Use one Render **Web Service** for the API and three **Background Worker**
services from the same repository and `backend` root directory. For each
service:

- Build command: `npm ci && npm run build`
- API start command: `npm start`
- Publisher start command: `npm run start:publisher`
- Dispatch worker start command: `npm run start:dispatch-worker`
- Offer expiration worker start command: `npm run start:expiration-worker`

Set the same compatible database, Redis, and signing configuration on all four
services. Deploy the same code revision to each service. Worker health is not
reported by the API health endpoints; inspect each worker's Render status and
logs.

## Environment variable names

Set values in Render's environment configuration; do not commit them.

| Variable | Required | Purpose |
|---|---:|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `REDIS_URL` | Yes | Redis connection string used by BullMQ and readiness |
| `JWT_SECRET` | Yes | Signing secret for access tokens; use a high-entropy secret |
| `CORS_ORIGINS` | For browser clients | Comma-separated exact allowed origins; empty disables cross-origin access |
| `TRUST_PROXY_HOPS` | Recommended | Trusted proxy hop count for client IP/rate-limit handling; use the known Render proxy topology |
| `TRACKING_AVERAGE_SPEED_KMH` | No | Positive finite approximate ETA speed; defaults to `25` |
| `PAYMENT_WEBHOOK_SECRET` | Yes (for payments) | Shared HMAC-SHA256 secret for verifying `POST /api/payments/webhook` |
| `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` | No | Replay protection window in seconds; defaults to `300` |
| `PORT` | Platform-provided | HTTP listen port |
| `NODE_ENV` | Recommended | Set to `production` for deployed services |

`TEST_DATABASE_URL` is for local/test automation only and must point to the
isolated `tomato_live_test` database. Do not configure production services with
it.

## Database migrations

This repository currently has no migration runner or migration-history table.
For a new, empty database, apply `database/migrations/001_initial_schema.sql`
through `013_pay_later_default.sql` exactly once, in numeric order. The
[database README](database/README.md) contains the PowerShell command.

For an existing installation already at migration 008, apply only
`database/migrations/009_rider_approval.sql`, once, after verifying the target
database and preparing an appropriate backup. Do not rerun migration 001
against populated data. Record each applied migration in the deployment change
record. Do not apply a migration if the database identity is uncertain.

For an existing installation at migration 012, apply only
`database/migrations/013_pay_later_default.sql`, once.

Migration 009 adds the approval field with an unapproved default, including for
existing rider rows. Review existing riders and explicitly approve each
authorized account with the operator provisioning command before resuming
dispatch to those accounts.

## Operator account provisioning

After building and applying migrations, run `npm run provision:user` from the
`backend` directory in a trusted operator terminal with `DATABASE_URL` set.
The script can create a `RIDER` or `ADMIN`, or approve an existing rider by
email. New rider password input is hidden; the rider starts approved and
offline. The rider must log in, submit a fresh location and set availability
to `AVAILABLE` before dispatch can offer work. Never pass passwords as
command-line arguments or use hardcoded credentials.

Public registration creates customer accounts only. Never expose the
provisioning command as an unauthenticated HTTP endpoint.

## Health checks and tracking client

- `GET /health` — API process liveness only.
- `GET /health/db` — PostgreSQL connectivity.
- `GET /health/ready` — PostgreSQL and Redis connectivity; it does not prove
  that any background worker is alive.

Use `fetch` with the Bearer `Authorization` header to consume the SSE endpoint
from a browser. Native `EventSource` cannot set this header. Do not put
long-lived access tokens in query parameters.

## Local checks

From `backend`, run:

```powershell
npm run typecheck
npm run build
npm run test:dispatch
npm run test:lifecycle
npm run test:tracking
npm run test:payment
```

The dispatch and lifecycle suites need `TEST_DATABASE_URL` set to the isolated
`tomato_live_test` database. They create and drop only a random schema inside
that database. Without it those suites report skipped, not passed. Tracking
unit tests run without PostgreSQL.

## Operational limits

- Login (20 per 15 minutes) and registration (8 per 15 minutes) use the
  in-memory rate-limit store. Counts are per API process; configure a shared
  store before relying on global limits across multiple API instances.
- Tracking streams are process-local, capped at 100 per API process and five
  per customer per process, and close after 30 minutes.
- Redis and PostgreSQL readiness does not establish worker health. Monitor all
  three worker processes independently.
- ETA is straight-line and approximate. No load-test evidence is included, so
  no throughput or 50,000-orders-per-day claim is made.
