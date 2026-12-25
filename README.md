# Tomato Live

Tomato Live is a backend-focused order dispatch and live-tracking service for a
single city. PostgreSQL is the source of truth for users, orders, offers and
assignments. Redis and BullMQ carry asynchronous dispatch jobs; a transactional
outbox ensures order creation is not lost if the queue is temporarily
unavailable.

## Implemented backend

- Customer registration, login and authenticated order creation/retrieval.
- Customer cancellation before pickup, with assignment and rider capacity
  release in the same PostgreSQL transaction.
- Operator-provisioned administrators and approved riders. Public registration
  creates customer accounts only.
- Nearest eligible rider selection, expiring offers, transactional acceptance,
  pickup and delivery.
- Idempotency keys, an outbox publisher, a dispatch worker and an offer
  expiration/recovery worker.
- Customer-owned SSE tracking with current snapshots, approximate ETA,
  subscriber limits, disconnect cleanup and bounded slow-consumer buffering.
- PostgreSQL/Redis readiness checks and request rate limits for login and
  registration.

## Local development

From `backend`, configure the environment variables listed in
[the deployment runbook](backend/DEPLOYMENT.md), then run:

```powershell
npm install
npm run dev
```

The API and each worker are separate processes. The production build and
individual start commands are documented in the
[deployment runbook](backend/DEPLOYMENT.md).

## Database and documentation

Apply migrations in filename order to a new database; do not rerun baseline
migrations against a populated database. See the [database migration notes](backend/database/README.md).

- [API documentation](docs/api-documentation.md)
- [Architecture](docs/architecture.md)
- [Database schema](docs/database-schema.md)
- [Requirements and known validation limits](docs/requirements.md)
- [Render deployment runbook](backend/DEPLOYMENT.md)

No 50,000-orders-per-day capacity claim is made. Load testing and measured
deployment limits remain outstanding.
