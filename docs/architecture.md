
<div align="center">

# 🏛️ Tomato Live — System Architecture

**Modular monolith with decoupled background workers, transactional outbox, and bounded SSE tracking.**

[![Architecture](https://img.shields.io/badge/Style-Modular_Monolith_+_Workers-6366F1?style=for-the-badge)](#1--overview)
[![Source of Truth](https://img.shields.io/badge/PostgreSQL-ACID_&_Row_Locks-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](#42--postgresql)
[![Queue](https://img.shields.io/badge/BullMQ_+_Redis-Async_Dispatch-DC382D?style=for-the-badge&logo=redis&logoColor=white)](#43--redis)
[![Streaming](https://img.shields.io/badge/Live_Updates-Batched_SSE-00B4D8?style=for-the-badge)](#45--sse-tracking)
[![Target](https://img.shields.io/badge/Deployment-Render_&_Docker-22C55E?style=for-the-badge&logo=render&logoColor=white)](#9--deployment-view)

[Overview](#1--overview) • [Tech Stack](#2--technology-choices) • [Logical Architecture](#3--logical-architecture) • [Components](#4--component-responsibilities) • [Workflows](#5--core-workflows) • [Failure Handling](#6--failure-handling) • [Security](#7--security) • [Observability](#8--observability) • [Deployment](#9--deployment-view)

</div>

---

## 1. 🧭 Overview

Tomato Live uses **one backend codebase** divided into domain modules. The HTTP API and dispatch workers may run as separate processes from the same codebase—keeping the initial system straightforward while allowing background dispatch work to execute independently of request handling.

- **Document Status:** Current implementation and deployment notes
- **Architecture Style:** Modular monolith with background worker processes
- **Deployment Target:** Render (subject to available service and database limits)

---

## 2. 🛠️ Technology Choices

> **Stack Foundation:** The API and background workers are built with **Node.js**, **TypeScript**, **Express**, **PostgreSQL**, **BullMQ**, and **Redis**.

| Component | Technology | Responsibility |
| :--- | :--- | :--- |
| **API** | Node.js + Express | HTTP endpoints and request orchestration |
| **Primary Database** | PostgreSQL | Durable orders, riders, assignments, and state |
| **Location / Candidate Lookup** | PostgreSQL | Durable latest rider locations and Haversine candidate ranking |
| **Job Queue** | BullMQ + Redis | Asynchronous dispatch jobs, retries, and delayed work |
| **Live Updates** | Server-Sent Events | One-way server-to-customer tracking stream |
| **Containers** | Docker / Docker Compose | Reproducible local environment |
| **Load Testing** | k6 | API and dispatch performance tests |

---

## 3. 🎨 Logical Architecture

```mermaid
flowchart TB
    classDef client fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#f8fafc
    classDef api fill:#065f46,stroke:#34d399,stroke-width:2px,color:#ecfdf5
    classDef db fill:#1e3a8a,stroke:#60a5fa,stroke-width:2px,color:#eff6ff
    classDef queue fill:#7f1d1d,stroke:#f87171,stroke-width:2px,color:#fef2f2
    classDef worker fill:#581c87,stroke:#c084fc,stroke-width:2px,color:#faf5ff
    classDef stream fill:#78350f,stroke:#fbbf24,stroke-width:2px,color:#fffbeb

    Customer([📱 Customer Client]):::client
    Rider([🛵 Rider Client]):::client
    API[🚀 Express API]:::api
    DB[(🐘 PostgreSQL)]:::db
    Redis[(⚡ Redis)]:::queue
    Queue[[📨 BullMQ Dispatch Queue]]:::queue
    Publisher[📤 Outbox Publisher]:::worker
    Worker[⚙️ Dispatch Worker]:::worker
    SSE((📡 SSE Tracking Stream)):::stream

    Customer -->|HTTPS REST| API
    Rider -->|HTTPS REST: location / status| API
    API -->|Order & outbox transaction| DB
    Publisher -->|Claim & mark events| DB
    Publisher -->|Publish stable job IDs| Queue
    Queue --- Redis
    Queue --> Worker
    Worker -->|Rank candidates, create offers| DB
    Rider -->|Accept / pickup / complete| API
    API -->|Assignment transaction| DB
    API -->|Batched tracking polling| DB
    API --> SSE
    SSE -->|Live updates| Customer
```

> **ℹ️ Architectural Note:** Redis is currently used strictly for **BullMQ**—not for rider `GEO` lookup or tracking Pub/Sub. SSE tracking uses bounded, batched PostgreSQL polling.

---

## 4. 🧩 Component Responsibilities

### 4.1 🚀 Express API

- Validate incoming requests.
- Authenticate active users and enforce role/resource authorization (`RIDER` access requires operator approval).
- Create, retrieve, and cancel customer-owned orders.
- Accept rider location, availability, capacity, and assignment state transitions.
- Persist `ORDER_CREATED` outbox events atomically as part of order creation.
- Expose an SSE endpoint for authorized order tracking.
- Apply per-process rate limits to public login and registration endpoints.
- Return consistent errors and health status.

> ⚠️ The API does **not** perform lengthy dispatch processing synchronously inside the order-creation request.

### 4.2 🐘 PostgreSQL

PostgreSQL is the strict source of truth for:

- Users and riders.
- Orders and order items / load requirements.
- Current and historical assignments.
- Order status transitions.
- Durable records needed for dispatch recovery.

Assignment correctness is enforced here using **ACID transactions, deterministic row locks, and database constraints** (including a unique constraint / invariant preventing more than one active assignment per order).

### 4.3 ⚡ Redis & Process Topology

- Redis backs **BullMQ queue infrastructure** used by dispatch workers.
- Rider candidates are currently read and ranked directly in **PostgreSQL**.
- Producer connections fail promptly so the outbox publisher can safely retry if Redis is temporarily unavailable.

**Independent Process Startup (post `npm run build`):**

| Process | Start Command |
| --- | --- |
| **HTTP API Server** | `npm start` |
| **Outbox Publisher** | `npm run start:publisher` |
| **Dispatch Worker** | `npm run start:dispatch-worker` |
| **Offer Expiration Worker** | `npm run start:expiration-worker` |

### 4.4 ⚙️ BullMQ Worker

- Consume dispatch jobs published from the durable outbox.
- Find and lock the nearest eligible riders; offer the order to the nearest still-eligible rider.
- Leave actual assignment creation to the authenticated rider's acceptance transaction.
- Handle no-candidate outcomes gracefully.
- Retry transient failures with bounded backoff.
- Avoid duplicate side effects when a job is delivered more than once.
- Record durable state to recover jobs that fail or become stuck.

> 💡 A queue job is a **request to attempt dispatch**, not proof that an assignment succeeded.

### 4.5 📡 SSE Tracking

- Customers open `GET /api/orders/:id/track`.
- The server verifies order ownership before emitting an initial state snapshot followed by incremental tracking updates.
- Reconnects receive a fresh current snapshot.
- SSE is ideal because live tracking is strictly server-to-client, while rider location updates arrive via a separate authenticated HTTP endpoint.

---

## 5. 🔄 Core Workflows

### 5.1 Order Creation & Dispatch

1. **Idempotent Submission:** Customer submits an order with an `Idempotency-Key`.
2. **Atomic Persistence:** PostgreSQL atomically stores the `CREATED` order, items, replay response, and `ORDER_CREATED` outbox row.
3. **Outbox Relay:** The outbox publisher claims pending rows and publishes BullMQ jobs with stable, outbox-derived IDs.
4. **Candidate Ranking & Offer:** The dispatch worker locks the order, ranks active approved riders with fresh locations by straight-line distance, locks/revalidates the **nearest five**, and creates one **30-second offer** for the nearest rider still eligible. An expired rider is not offered the same order again; redispatch advances to the next eligible rider.
5. **Transactional Acceptance:** A rider accepts an offer via the authenticated API; the transaction rechecks active account, state, location freshness, and capacity before creating one active assignment and incrementing rider load.
6. **Expiration & Redispatch:** Unaccepted offers expire and controlled redispatch is scheduled automatically.
7. **Completion / Cancellation:** Pickup, delivery completion, and eligible customer cancellation use transactional state transitions; delivery or cancellation releases assigned rider capacity.

### 5.2 🔒 Concurrency & Assignment Safety

PostgreSQL is the final concurrency authority. The implementation enforces safety by:

- Locking the **order row** before offer/assignment state changes.
- Locking **riders in deterministic ID order** during dispatch, and locking the assigned rider during acceptance and load release.
- Locking the order to prevent competing dispatch, cancellation, and acceptance transitions.
- Enforcing **one active assignment per order** with a database constraint where practical.
- Committing assignment and capacity/state changes in a single atomic transaction (rolling back all changes if any step fails).
- Making all retries idempotent.

> 🧪 Locking order is consistent within every transaction, and dispatch integration tests actively exercise concurrent workers competing for the same rider.

### 5.3 📍 Rider Location Update & Tracking

1. Rider sends an authenticated location update with a client timestamp.
2. API validates coordinates, timestamp skew, and ordering, then updates the durable latest location and history in PostgreSQL.
3. SSE subscribers are polled in bounded batches; updates include an approximate **Haversine ETA** whenever rider location is fresh.

---

## 6. 🛡️ Failure Handling

| Failure Scenario | Expected System Behaviour |
| --- | --- |
| **Redis unavailable** | Outbox events remain durable in PostgreSQL and the publisher retries; no assignment is claimed |
| **PostgreSQL unavailable** | Fail the operation safely; never claim an assignment succeeded |
| **Worker crashes** | BullMQ retry/recovery reprocesses the job; assignment state remains idempotent |
| **Duplicate job** | Re-check durable order/assignment state and prevent duplicate assignment |
| **No eligible rider** | Keep order unassigned and schedule/allow a controlled retry |
| **Rider location stale** | Exclude candidate from dispatch or apply an explicit freshness policy |
| **SSE disconnect** | Client reconnects and receives current state snapshot before subsequent updates |

---

## 7. 🔐 Security

- Validate all request bodies, query parameters, and path parameters.
- Store all secrets exclusively in environment variables.
- Revalidate active user status and token role on every protected request.
- Public registration creates `CUSTOMER` accounts only; trusted operator provisioning (`npm run provision:user`) is required for `ADMIN` and approved `RIDER` accounts.
- Authorize customers to track **only** their own orders.
- Authorize riders to update **only** their own location and permitted order states.
- Enforce IP-based in-memory rate limits on login and registration (counts are per API process).
- Restrict cross-origin browser access via the `CORS_ORIGINS` allowlist (empty disables CORS).
- Never expose internal stack traces, database details, or credentials.
- Enforce `HTTPS` across deployed environments.

---

## 8. 📈 Observability

- **Health Endpoints:** API liveness at `/health`, PostgreSQL connectivity at `/health/db`, and combined PostgreSQL/Redis readiness at `/health/ready`.
- **Logging:** Console logs tagged with order/dispatch identifiers and worker error context.
- **Auditability:** Durable dispatch attempt and terminal failure records stored in PostgreSQL.

> ⚠️ **Current Gaps:** `/health/ready` does not verify worker process health. Metrics and structured centralized logging are not yet implemented.

---

## 9. ☁️ Deployment View

- Initial deployment uses separate **Render** services for the HTTP API and background workers, backed by managed **PostgreSQL** and a BullMQ-compatible **Redis** provider.
- Actual service availability, connection limits, persistence, and pricing must be verified prior to production rollout.
- **Docker / Docker Compose** ensures reproducible local environments and may also be used for containerized deployment.

---

## 10. 📋 Deployment & Remaining Decisions

- **Capacity Model:** Define the abstract rider/order capacity unit with the frontend/domain model.
- **Environment Config:** Configure `CORS_ORIGINS`, PostgreSQL, and Redis endpoints per deployment environment.
- **Account Provisioning:** Provision `ADMIN` and `RIDER` accounts via the operator-only `npm run provision:user` CLI; public signup cannot create privileged accounts.
- **ETA Calibration:** Configure `TRACKING_AVERAGE_SPEED_KMH` (current ETA is straight-line Haversine and not traffic-aware).
- **Location Freshness:** Rider location freshness threshold is `60 seconds`; the `30-second` future-skew allowance should be reviewed against operational needs.
- **Observability & Scale Gaps:** No historical SSE replay, shared/distributed rate-limit store, worker health endpoint, or load-test evidence is currently present.
- **Throughput Disclaimer:** No `50,000-orders-per-day` capacity claim is supported without measured load tests.
```
