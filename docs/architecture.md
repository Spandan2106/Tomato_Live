# Tomato Live — Architecture

**Document status:** Initial design  
**Architecture style:** Modular monolith with background worker process  
**Deployment target:** Render (subject to available service and database limits)

## 1. Overview

Tomato Live uses one backend codebase divided into domain modules. The HTTP API and dispatch worker may run as separate processes from the same codebase. This keeps the initial system straightforward while allowing background dispatch work to run independently of request handling.

## 2. Technology choices

| Component | Planned technology | Responsibility |
|---|---|---|
| API | Node.js + Express | HTTP endpoints and request orchestration |
| Primary database | PostgreSQL | Durable orders, riders, assignments and state |
| Location/cache layer | Redis | Fast nearby-rider candidate lookup and ephemeral state |
| Job queue | BullMQ | Asynchronous dispatch jobs, retries and delayed work |
| Live updates | Server-Sent Events | One-way server-to-customer tracking stream |
| Containers | Docker / Docker Compose | Reproducible local environment |
| Load testing | k6 | API and dispatch performance tests |

Specific package versions and the JavaScript/TypeScript choice will be recorded during implementation.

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
    API -->|Persist orders and state| DB
    API -->|Candidate lookup / location cache| Redis
    API -->|Enqueue dispatch request| Queue
    Queue --> Worker
    Worker -->|Read and transactionally assign| DB
    Worker -->|Candidate lookup| Redis
    Rider -->|Location updates| API
    API -->|Publish tracking event| Redis
    Redis --> SSE
    API --> SSE
    SSE -->|Live updates| Customer
```

The diagram is a logical view. The exact event distribution implementation will be finalized during coding. If Redis Pub/Sub is used for tracking fan-out, PostgreSQL remains the durable source of order and assignment state.

## 4. Component responsibilities

### 4.1 Express API

- Validate incoming requests.
- Authenticate and authorize users once the auth design is implemented.
- Create and retrieve orders.
- Accept rider location and availability updates.
- Enqueue dispatch requests.
- Expose an SSE endpoint for authorized order tracking.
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

- GEO-based nearby-rider candidate lookup.
- Short-lived rider location and availability data where appropriate.
- Queue infrastructure used by BullMQ.
- Optional Pub/Sub distribution of tracking events.

Redis candidate data can be stale or incomplete. Every candidate must be revalidated against PostgreSQL before an assignment is committed. The system must have a fallback/reconciliation strategy if Redis is unavailable.

### 4.4 BullMQ worker

- Consume dispatch jobs.
- Find nearby candidate riders.
- Attempt a safe assignment transaction.
- Handle no-candidate outcomes.
- Retry transient failures with bounded backoff.
- Avoid duplicate effects when a job is delivered more than once.
- Record enough state to recover jobs that fail or become stuck.

A queue job is a request to attempt dispatch, not proof that an assignment succeeded.

### 4.5 SSE tracking

The customer opens `GET /api/v1/orders/:orderId/track`. The server sends tracking events while the order is active. The client must be able to reconnect and obtain the latest known state.

SSE is suitable because tracking is server-to-client. Rider location updates use a separate authenticated HTTP endpoint.

## 5. Core workflows

### 5.1 Order creation and dispatch

1. Customer submits an order.
2. API validates the request.
3. PostgreSQL stores the order in a dispatchable state.
4. API enqueues a dispatch job using a stable order-based job identifier.
5. API returns the order identifier and current status.
6. Worker processes the job and queries Redis for nearby rider candidates.
7. Worker checks candidate freshness and eligibility.
8. Worker starts a PostgreSQL transaction and locks/revalidates the relevant rider and order records.
9. Worker verifies available capacity and that the order has no active assignment.
10. Worker inserts the assignment and updates the relevant state atomically.
11. If no eligible rider can be assigned, the order remains unassigned with a retryable/operational status.

### 5.2 Concurrency and assignment safety

PostgreSQL is the final authority. The implementation must:

- Lock the rider row (or use an equivalent concurrency-safe reservation strategy) during capacity validation and assignment.
- Lock or conditionally update the order to prevent competing assignments.
- Enforce one active assignment per order with a database constraint where practical.
- Commit assignment and capacity/state changes in one transaction.
- Roll back all changes if any part fails.
- Make retries idempotent.

The exact locking order should be consistent to reduce deadlock risk. Tests must exercise two workers and two orders competing for the same rider.

### 5.3 Rider location update and tracking

1. Rider sends an authenticated location update.
2. API validates coordinates and timestamp.
3. API updates the latest location in Redis and persists location data according to the chosen retention strategy.
4. API publishes a tracking update for active orders associated with that rider.
5. SSE subscribers receive the update and an updated ETA when available.

The final implementation must define how the latest location is recovered after Redis restart and how stale updates are rejected.

## 6. Failure handling

| Failure | Expected behaviour |
|---|---|
| Redis unavailable | Do not make an unsafe assignment; use a defined fallback or retry path |
| PostgreSQL unavailable | Fail the operation safely; do not claim an assignment succeeded |
| Worker crashes | BullMQ retry/recovery processes the job; assignment remains idempotent |
| Duplicate job | Re-check durable order/assignment state and avoid duplicate assignment |
| No eligible rider | Keep order unassigned and schedule/allow a controlled retry |
| Rider location stale | Exclude candidate or apply an explicit freshness policy |
| SSE disconnect | Client reconnects and receives current state before subsequent updates |

## 7. Security

- Validate all request bodies, query parameters and path parameters.
- Keep secrets in environment variables.
- Authenticate customers and riders.
- Authorize customers to track only their own orders.
- Authorize riders to update only their own location and permitted order state.
- Apply rate limits to sensitive or frequently called endpoints.
- Avoid exposing internal errors, database details or credentials.
- Use HTTPS in deployed environments.

## 8. Observability

The implementation should provide:

- Liveness and readiness/health endpoints.
- Structured logs for order and dispatch identifiers.
- Dispatch job attempt and failure information.
- Metrics for dispatch latency, assignment success, no-rider outcomes and queue failures.
- Database and Redis connectivity visibility.

## 9. Deployment view

The initial deployment may use separate Render services for the API and worker, with managed PostgreSQL and a Redis provider compatible with BullMQ. Actual service availability, connection limits, persistence and pricing must be checked before deployment. Docker is used for local reproducibility and may also be used for deployment.

## 10. Decisions to validate during implementation

- Exact rider capacity unit and whether capacity is released at pickup, completion or cancellation.
- Whether “nearest” means straight-line distance or road travel time.
- Rider location freshness threshold.
- ETA calculation method and whether an external routing service is available.
- Redis outage fallback behaviour.
- Tracking event fan-out and reconnect strategy.
- Authentication mechanism and role model.
