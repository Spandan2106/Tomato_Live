
<div align="center">

# 🗄️ Tomato Live — PostgreSQL Database Schema

**ACID source of truth, Entity-Relationship model, partial unique guards, and transactional lock ordering.**

[![Database](https://img.shields.io/badge/Database-PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](#1--design-principles)
[![Migrations](https://img.shields.io/badge/Migrations-001_to_013-10B981?style=for-the-badge)](../backend/database/migrations/)
[![UUIDs](https://img.shields.io/badge/Primary_Keys-pgcrypto_UUIDv4-6366F1?style=for-the-badge)](#1--design-principles)
[![Concurrency](https://img.shields.io/badge/Concurrency-Row_Locks_&_Partial_Indexes-F59E0B?style=for-the-badge)](#4--safe-assignment-transaction)
[![Status](https://img.shields.io/badge/Status-Current_Implementation-22C55E?style=for-the-badge)](#)

[Design Principles](#1--design-principles) • [ER Diagram](#2--entity-relationship-diagram) • [Tables](#3--tables--relationships) • [Constraints & Indexes](#4--important-constraints--indexes) • [Safe Transactions](#5--safe-assignment-transaction) • [Boundaries](#6--current-boundaries)

</div>

---

## 1. 🧭 Design Principles

- **Document Status:** Current implementation
- **Database Engine:** PostgreSQL
- **Migrations Directory:** [`backend/database/migrations/`](../backend/database/migrations/) (`001`–`013`)
- **Single Source of Truth:** PostgreSQL is authoritative for users, riders, orders, assignments, offers, and durable dispatch state.
- **Time & Identifiers:** All timestamps use `TIMESTAMPTZ` defaulting to the PostgreSQL server clock; UUIDs are generated via PostgreSQL's `pgcrypto` extension.
- **Capacity Model:** Capacity is represented as a positive abstract numeric unit. `orders.required_capacity` is the authoritative amount reserved for an assignment; `order_items` describes how that amount was derived.
- **Spatial Ranking vs. Transport:** Dispatch candidates are ranked via a PostgreSQL **Haversine** query; Redis is used strictly by BullMQ for dispatch job transport.
- **Durable Queue State:** Queue state is never the source of truth—outbox events and dispatch attempts are durably persisted in PostgreSQL.

---

## 2. 🧬 Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o| riders : "1:1 profile (UUID PK/FK)"
    users ||--o{ orders : "places (customer)"
    users ||--o{ idempotency_keys : "owns"
    orders ||--|{ order_items : "contains (cascade)"
    orders ||--o{ dispatch_offers : "generates"
    orders ||--o{ assignments : "tracked by (max 1 ACTIVE)"
    riders ||--o{ rider_locations : "logs history (cascade)"
    riders ||--o{ dispatch_offers : "receives"
    riders ||--o{ assignments : "fulfills"
    orders ||--o{ dispatch_outbox : "dispatch events"
    orders ||--o{ dispatch_attempts : "dispatch execution"
    orders ||--o{ dispatch_job_failures : "terminal failures"

    users {
        uuid id PK
        text email UK "case-insensitive unique"
        text role "CUSTOMER | RIDER | ADMIN"
        text password_hash "nullable (migration 007)"
        timestamptz created_at
    }

    riders {
        uuid user_id PK, FK
        boolean is_approved "default false (migration 009)"
        text availability_status "AVAILABLE | OFFLINE"
        numeric max_capacity
        numeric current_load "0 <= load <= max_capacity"
        timestamptz last_location_at
    }

    orders {
        uuid id PK
        uuid customer_id FK
        numeric delivery_latitude
        numeric delivery_longitude
        numeric required_capacity
        text status "CREATED -> DELIVERED | CANCELLED"
    }

    order_items {
        uuid id PK
        uuid order_id FK
        numeric capacity_units
    }

    assignments {
        uuid id PK
        uuid order_id FK
        uuid rider_id FK
        numeric assigned_capacity
        text status "ACTIVE | COMPLETED | CANCELLED"
    }

    dispatch_offers {
        uuid id PK
        uuid order_id FK
        uuid rider_id FK
        text status "PENDING | ACCEPTED | EXPIRED"
        timestamptz expires_at
    }

    rider_locations {
        uuid id PK
        uuid rider_id FK
        timestamptz recorded_at
        timestamptz received_at
    }

    idempotency_keys {
        uuid customer_id PK, FK
        text idempotency_key PK
        text request_hash
        jsonb response_payload
    }

    dispatch_outbox {
        uuid id PK
        text event_type
        text status
    }

    dispatch_attempts {
        text job_id
        integer attempt_number
        text outcome "STARTED | ASSIGNED | NO_RIDER | FAILED"
    }

    dispatch_job_failures {
        text job_id
        uuid outbox_id
        uuid order_id
        integer attempts
        text reason
        text stack
    }
```
## 3. 📊 Tables & Relationships

### 👤 Core Identity & Fleet Tables

| Table | Role & Key Constraints |
| --- | --- |
| **`users`** | Stores `CUSTOMER`, `RIDER`, and `ADMIN` identities (`role` constrained via `CHECK`). Enforces case-insensitive email uniqueness via `users_email_lower_uidx`. Migration `007` adds `password_hash` for registration/login. Public signup creates `CUSTOMER` accounts only; trusted operator provisioning creates `ADMIN` and `RIDER` accounts. |
| **`riders`** | Uses `users.id` as both **Primary Key and Foreign Key**. Stores approval state, availability, `max_capacity`, committed `current_load`, and latest durable location snapshot (not cached in Redis). New rows—and pre-existing rows when migration `009` adds the column—default to **unapproved** and require explicit operator approval. `CHECK` constraints enforce `0 <= current_load <= max_capacity`. |
| **`rider_locations`** | Stores append-only durable location history with both client-reported `recorded_at` and server `received_at` timestamps. Cascades on rider deletion. |

### 📦 Order & Assignment Lifecycle Tables

| Table | Role & Key Constraints |
| --- | --- |
| **`orders`** | Belongs to one customer (`users`); stores destination coordinates, `required_capacity`, and lifecycle status (`CREATED`, `READY_FOR_DISPATCH`, `ASSIGNED`, `PICKED_UP`, `DELIVERED`, `CANCELLED`). |
| **`order_items`** | Stores the itemized load breakdown per order (cascades on order delete). Intentionally decoupled from assignment quantity so dispatch transactions reserve one stable value (`orders.required_capacity`). |
| **`assignments`** | Tracks current and historical rider-to-order assignments. Partial unique index `assignments_one_active_order_uidx` permits **at most one `ACTIVE` row per order**. Snapshots `assigned_capacity` added to the rider's load and releases it transactionally upon delivery or pre-pickup cancellation. |

### ⚙️ Dispatch Reliability & Idempotency Tables

| Table | Role & Key Constraints |
| --- | --- |
| **`dispatch_offers`** | Stores time-bound rider offers and responses. Partial unique indexes allow **only one `PENDING` offer per `(order, rider)`** and **only one `ACCEPTED` offer per `order`**. |
| **`dispatch_outbox`** | Stores `ORDER_CREATED` and redispatch events for reliable BullMQ publication. Claimed in batches using `FOR UPDATE SKIP LOCKED`; publisher failures retry safely. |
| **`dispatch_attempts`** | Audits dispatch job execution attempts and outcomes (`STARTED`, `ASSIGNED`, `NO_RIDER`, `FAILED`) with a unique `(job_id, attempt_number)` constraint. |
| **`idempotency_keys`** | Stores each customer's order-creation key, request hash, and replayable response under a unique `(customer_id, idempotency_key)` constraint. |
| **`dispatch_job_failures`** | Persists terminal BullMQ dispatch failures for operational inspection and recovery. |

---

## 4. 🛡️ Important Constraints & Indexes

### 🔒 Referential & Check Guards

* **Foreign Keys:** Protect all entity relationships—customer/order and rider/assignment deletions are **restricted**, while `order_items` and `rider_locations` **cascade** with their parent.
* **`CHECK` Constraints:** Validate non-empty names, valid roles and statuses, positive capacity/quantities, valid latitude/longitude bounds, `current_load` range bounds, and active/completed timestamp consistency.

### ⚡ Performance & Uniqueness Indexes

| Index / Constraint | Table | Purpose |
| --- | --- | --- |
| `users_email_lower_uidx` | `users` | Enforces case-insensitive email uniqueness. |
| `orders_dispatch_queue_idx` | `orders` | Accelerates lookup of `READY_FOR_DISPATCH` orders. |
| `riders_availability_idx` | `riders` | Speeds up filtering available riders by operational load fields. |
| `riders_last_location_idx` | `riders` | Accelerates location freshness checks during dispatch. |
| `assignments_one_active_order_uidx` | `assignments` | Database-level partial unique guard against duplicate active assignments. |
| `assignments_rider_status_idx` | `assignments` | Supports active-work and capacity aggregation queries per rider. |
| `dispatch_offers_one_pending_order_rider_uidx` | `dispatch_offers` | Prevents duplicate pending offers for the same `(order, rider)` pair. |
| `dispatch_offers_one_accepted_order_uidx` | `dispatch_offers` | Guarantees at most one accepted offer per order. |
| `dispatch_offers_pending_expiry_idx` | `dispatch_offers` | Accelerates the expiration worker's scan for overdue pending offers (added in Migration `008`). |
| `dispatch_outbox_redispatch_round_uidx` | `dispatch_outbox` | Deduplicates redispatch rounds. |
| `(customer_id, idempotency_key)` | `idempotency_keys` | Prevents duplicate order creation on retried client requests. |
| Polling & Recovery Indexes | `rider_locations`, `dispatch_outbox`, `dispatch_attempts`, `dispatch_job_failures` | Support background worker polling, auditing, and failure recovery. |

> **📜 Key Schema Migrations:**
> * **Migration `007`:** Adds nullable `users.password_hash` required for registration/login.
> * **Migration `008`:** Adds the partial index (`dispatch_offers_pending_expiry_idx`) for offer-expiration polling.
> * **Migration `009`:** Permits the `ADMIN` role and adds the rider approval flag (`is_approved`).

---

## 5. 🔐 Safe Assignment Transaction

```mermaid
flowchart LR
    classDef step fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#f8fafc
    classDef lock fill:#7f1d1d,stroke:#f87171,stroke-width:2px,color:#fef2f2
    classDef commit fill:#065f46,stroke:#34d399,stroke-width:2px,color:#ecfdf5

    A[1. Order Creation]:::step -->|Single TX| B["orders + idempotency_keys<br/>+ dispatch_outbox"]:::commit
    B -->|FOR UPDATE SKIP LOCKED| C[2. Outbox Publisher]:::step
    C -->|Stable Job ID| D[3. Dispatch Worker]:::step
    D -->|Lock Order + Top 5 Riders| E["Create 30s Offer<br/>(Skip Prior Riders)"]:::lock
    E -->|Rider Accepts| F["Lock Order & Rider<br/>Recheck Eligibility"]:::lock
    F -->|Single TX| G["Insert ACTIVE Assignment<br/>+ Increment Rider Load"]:::commit
    G -->|Deliver / Cancel| H["Lock Order, Assignment, Rider<br/>Release Load + End TX"]:::commit
```

* **Order Creation & Outbox:** Order creation, its `idempotency_keys` record, and the `ORDER_CREATED` outbox row commit together. The publisher claims pending rows atomically and uses **stable BullMQ job IDs** so publication retries never spawn duplicate dispatch jobs.
* **Candidate Selection & Offer:** Dispatch locks the order, selects the **5 nearest** active, approved, available riders with fresh locations, then locks and revalidates rider and user rows before creating a 30-second offer for the nearest still-eligible rider. Riders who previously received an offer for that order are skipped on redispatch.
* **Transactional Acceptance:** Acceptance independently rechecks approval, account activity, offer expiry, order state, location freshness, and capacity while holding order and rider locks—then inserts the `ACTIVE` assignment and increments `current_load`.
* **Pickup, Delivery & Cancellation:** Pickup transitions order status without releasing capacity. Delivery or eligible customer cancellation locks the order, assignment, and rider, closes the assignment, updates order status, and releases `assigned_capacity` in **one atomic transaction**—with `assignments_one_active_order_uidx` serving as the final database-level guard.

---

## 6. ⚠️ Current Boundaries

* **Straight-Line Proximity:** Rider candidate lookup uses PostgreSQL straight-line Haversine distance; no road-network or traffic routing is used.
* **Abstract Capacity Units:** Assignment capacity is a numeric application unit; its exact business meaning must be agreed upon with the client/frontend.
* **Load Aggregate Consistency:** PostgreSQL `CHECK` constraints bound `current_load` (`0 <= current_load <= max_capacity`), while exact aggregate equality between `current_load` and all active `assigned_capacity` rows is maintained by application transactions rather than a database trigger.
* **Nullable Password Hash Compatibility:** Migration `007` adds `password_hash` as nullable to remain compatible with pre-existing populated schemas. Login rejects accounts lacking a usable stored hash; production deployments should verify legacy accounts prior to migration rollout.
```

