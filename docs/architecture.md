# Tomato Live — Architecture

**Document status:** Current implementation and deployment notes  
**Architecture style:** Modular monolith with background worker process  
**Deployment target:** Render (subject to available service and database limits)

## 1. Overview

Tomato Live uses one backend codebase divided into domain modules. The HTTP API and dispatch worker may run as separate processes from the same codebase. This keeps the initial system straightforward while allowing background dispatch work to run independently of request handling.

## 2. Technology choices

| Component | Technology | Responsibility |
|---|---|---|
| API | Node.js + Express | HTTP endpoints and request orchestration |
| Primary database | PostgreSQL | Durable orders, riders, assignments and state |
| Location/candidate lookup | PostgreSQL | Durable latest rider locations and Haversine candidate ranking |
| Job queue | BullMQ + Redis | Asynchronous dispatch jobs, retries and delayed work |
| Live updates | Server-Sent Events | One-way server-to-customer tracking stream |
| Containers | Docker / Docker Compose | Reproducible local environment |
| Load testing | k6 | API and dispatch performance tests |

The API and workers use Node.js, TypeScript, Express, PostgreSQL, BullMQ and Redis.

## 3. Logical architecture

```mermaid
flowchart TB
    Customer[Customer Client]
    Rider[Rider Client]
    API[Express API]
    DB[(PostgreSQL)]
    Redis[(Redis)]
    Queue[BullMQ Dispatch Queue]
    Worker[Dispatch Worker]
    SSE[SSE Tracking Stream]

    Customer -->|HTTPS REST| API
    Rider -->|HTTPS REST: location/status| API
    API -->|Order and outbox transaction| DB
    Publisher[Outbox Publisher] -->|Claim and mark events| DB
    Publisher -->|Publish stable job IDs| Queue
    Queue --> Worker[Dispatch Worker]
    Worker -->|Rank candidates, create offers| DB
    Rider -->|Accept/pickup/complete| API
    API -->|Assignment transaction| DB
    API -->|Batched tracking polling| DB
    API --> SSE
    SSE -->|Live updates| Customer
```

Redis is currently used for BullMQ, not rider GEO lookup or tracking Pub/Sub. SSE tracking uses bounded batched PostgreSQL polling.

## 4. Component responsibilities

### 4.1 Express API

- Validate incoming requests.
- Authenticate active users and enforce role/resource authorization. Rider
  access requires operator approval.
- Create, retrieve and cancel customer-owned orders.
- Accept rider location, availability, capacity and assignment state transitions.
- Persist order-created outbox events as part of order creation.
- Expose an SSE endpoint for authorized order tracking.
- Apply per-process rate limits to public login and registration endpoints.
- Return consistent errors and health status.

The API should not perform lengthy dispatch processing synchronously in the order-creation request.

### 4.2 PostgreSQL

PostgreSQL is the source of truth for:

- Users and riders.
- Orders and order items/load requirements.
- Current and historical assignments.
- Order status transitions.
- Durable records needed for dispatch recovery.

Assignment correctness must be enforced here using transactions, appropriate row locks, and database constraints. A unique constraint or equivalent invariant should prevent more than one active assignment per order.

### 4.3 Redis

Redis is used for:

- BullMQ queue infrastructure used by dispatch workers.

Rider candidates are currently read and ranked in PostgreSQL. Producer connections fail promptly so the outbox publisher can retry if Redis is unavailable.
After `npm run build`, the API and worker processes are started independently with `npm start`, `npm run start:publisher`, `npm run start:dispatch-worker` and `npm run start:expiration-worker`.

### 4.4 BullMQ worker

- Consume dispatch jobs published from the durable outbox.
- Find and lock the nearest eligible riders; offer the order to the nearest
  still-eligible rider.
- Leave actual assignment to the authenticated rider's acceptance transaction.
- Handle no-candidate outcomes.
- Retry transient failures with bounded backoff.
- Avoid duplicate effects when a job is delivered more than once.
- Record enough state to recover jobs that fail or become stuck.

A queue job is a request to attempt dispatch, not proof that an assignment succeeded.

### 4.5 SSE tracking

The customer opens `GET /api/orders/:id/track`. The server verifies order ownership before sending an initial snapshot and tracking updates. Reconnects receive a current snapshot.

SSE is suitable because tracking is server-to-client. Rider location updates use a separate authenticated HTTP endpoint.

## 5. Core workflows

### 5.1 Order creation and dispatch

1. Customer submits an order with an `Idempotency-Key`.
2. PostgreSQL atomically stores the `CREATED` order, items, replay response and `ORDER_CREATED` outbox row.
3. The outbox publisher claims pending rows and publishes BullMQ jobs with stable outbox-derived IDs.
4. The dispatch worker locks the order, ranks active approved riders with fresh
   locations by straight-line distance, locks/revalidates the nearest five and
   creates one 30-second offer for the nearest rider still eligible. An
   expired rider is not offered the same order again; redispatch advances to
   the next eligible rider.
5. A rider accepts an offer through the authenticated API; the transaction rechecks active account, state, location and capacity before creating one active assignment and updating rider load.
6. Offers expire and controlled redispatch is scheduled if none are accepted.
7. Pickup, completion and eligible customer cancellation use transactional state transitions; delivery/cancellation releases assigned capacity.

### 5.2 Concurrency and assignment safety

PostgreSQL is the final authority. The implementation:

- Lock the order row before offer/assignment state changes.
- Lock riders in deterministic ID order during dispatch and lock the assigned rider during acceptance and load release.
- Lock the order to prevent competing dispatch/cancellation/acceptance transitions.
- Enforce one active assignment per order with a database constraint where practical.
- Commit assignment and capacity/state changes in one transaction.
- Roll back all changes if any part fails.
- Make retries idempotent.

The locking order is consistent within each transaction. Dispatch integration tests exercise workers competing for the same rider.

### 5.3 Rider location update and tracking

1. Rider sends an authenticated location update with a client timestamp.
2. API validates coordinates, timestamp and ordering, then updates the durable latest location and history in PostgreSQL.
3. SSE subscribers are polled in bounded batches; updates include approximate Haversine ETA when location is fresh.

## 6. Failure handling

| Failure | Expected behaviour |
|---|---|
| Redis unavailable | Outbox events remain durable and the publisher retries; no assignment is claimed |
| PostgreSQL unavailable | Fail the operation safely; do not claim an assignment succeeded |
| Worker crashes | BullMQ retry/recovery processes the job; assignment remains idempotent |
| Duplicate job | Re-check durable order/assignment state and avoid duplicate assignment |
| No eligible rider | Keep order unassigned and schedule/allow a controlled retry |
| Rider location stale | Exclude candidate or apply an explicit freshness policy |
| SSE disconnect | Client reconnects and receives current state before subsequent updates |

## 7. Security

- Validate all request bodies, query parameters and path parameters.
- Keep secrets in environment variables.
- Revalidate active user status and token role on protected requests.
- Public registration creates customers only. Trusted operator provisioning is
  required for `ADMIN` and approved `RIDER` accounts.
- Authorize customers to track only their own orders.
- Authorize riders to update only their own location and permitted order state.
- Login and registration have IP-based in-memory rate limits; counts are not
  shared across API instances.
- Configure CORS with the `CORS_ORIGINS` allowlist. An empty value disables
  cross-origin browser access.
- Avoid exposing internal errors, database details or credentials.
- Use HTTPS in deployed environments.

## 8. Observability

The implementation provides:

- API liveness at `/health`, PostgreSQL connectivity at `/health/db`, and
  PostgreSQL/Redis readiness at `/health/ready`.
- Console logs with order/dispatch identifiers and worker errors.
- Durable dispatch attempt and terminal failure records.

The readiness endpoint does not confirm worker process health. Metrics and
structured centralized logging are not implemented.

## 9. Deployment view

The initial deployment may use separate Render services for the API and worker, with managed PostgreSQL and a Redis provider compatible with BullMQ. Actual service availability, connection limits, persistence and pricing must be checked before deployment. Docker is used for local reproducibility and may also be used for deployment.

## 10. Deployment and remaining decisions

- Define the capacity unit with the frontend/domain model.
- Configure CORS origins, database and Redis endpoints per deployment.
- Provision administrator and rider accounts through the operator-only
  `npm run provision:user` command; public signup cannot create privileged
  accounts.
- Configure `TRACKING_AVERAGE_SPEED_KMH`; current ETA is straight-line and not traffic-aware.
- Rider location freshness is 60 seconds; the 30-second future-skew allowance should be reviewed against operational needs.
- No historical SSE replay, shared/distributed rate-limit store, worker health
  endpoint, or load-test evidence is present.
- No 50,000-orders/day capacity claim is supported without measured load tests.
