# Tomato Live — PostgreSQL Database Schema

**Document status:** Phase 1 implemented  
**Database:** PostgreSQL  
**Migration:** [`backend/database/migrations/001_initial_schema.sql`](../backend/database/migrations/001_initial_schema.sql)

## 1. Design principles

- PostgreSQL is the source of truth for users, riders, orders, assignments and durable dispatch state.
- All timestamps use `TIMESTAMPTZ` and default to the PostgreSQL server clock.
- UUIDs are generated with PostgreSQL's `pgcrypto` extension.
- Capacity is represented as a positive abstract numeric unit. `orders.required_capacity` is the authoritative amount reserved for an assignment; order items can describe how that amount was derived.
- Redis may later cache rider locations and candidate sets, but assignment eligibility is revalidated in PostgreSQL.
- BullMQ may later use `dispatch_attempts` for durable job/attempt context; queue state is not treated as the source of truth.

## 2. Tables and relationships

### `users`

Stores customer and rider identities. `role` is constrained to `CUSTOMER` or `RIDER`; email uniqueness is case-insensitive through `users_email_lower_uidx`. A user can place many orders. Rider-specific operational data lives in the one-to-one `riders` table.

### `riders`

Uses the user's UUID as both primary key and foreign key. It stores availability, maximum capacity, committed current load, and the latest durable location snapshot. `current_load` must never be negative or exceed `max_capacity`. The latest snapshot gives the system a recovery source if Redis is unavailable or restarted.

### `orders`

Belongs to one customer and stores destination coordinates, required capacity, and lifecycle status. The supported statuses are `CREATED`, `READY_FOR_DISPATCH`, `ASSIGNED`, `PICKED_UP`, `DELIVERED`, and `CANCELLED`.

### `order_items`

Stores the order's item/load breakdown. It is intentionally separate from the assignment quantity so the dispatch transaction has one stable value (`orders.required_capacity`) to reserve.

### `assignments`

Stores current and historical rider/order relationships. An order may have historical records, but the partial unique index `assignments_one_active_order_uidx` permits only one row with `status = 'ACTIVE'` for an order. `assigned_capacity` is a snapshot of the amount added to the rider's load.

### `rider_locations`

Stores durable location history with both rider-reported time and server receive time. Redis can later be used for fast GEO lookup while this table remains the durable fallback/history.

### `dispatch_attempts`

Records dispatch job attempts and outcomes (`STARTED`, `ASSIGNED`, `NO_RIDER`, or `FAILED`). `(job_id, attempt_number)` is unique, which supports idempotent retry bookkeeping for future BullMQ workers.

## 3. Important constraints and indexes

- Primary and foreign keys protect all entity relationships. Customer/order and rider/assignment deletes are restricted; order items and rider location history cascade with their parent.
- `CHECK` constraints validate names, roles, statuses, positive capacity/quantities, coordinate ranges, load bounds, and active/completed timestamp consistency.
- `users_email_lower_uidx` enforces case-insensitive email uniqueness.
- `orders_dispatch_queue_idx` accelerates lookup of ready-to-dispatch orders.
- `riders_availability_idx` supports filtering available riders by operational load fields; `riders_last_location_idx` supports freshness checks.
- `assignments_one_active_order_uidx` is the database-level duplicate-assignment guard.
- `assignments_rider_status_idx` supports active-work and capacity queries by rider.
- Rider location and dispatch attempt indexes support latest-location and recovery queries.

## 4. Safe assignment transaction

Phase 1 does not implement dispatch. Future dispatch code must use one PostgreSQL transaction and a consistent lock order:

1. Lock the order with `SELECT ... FOR UPDATE` and confirm it is `READY_FOR_DISPATCH`.
2. Lock the candidate rider with `SELECT ... FOR UPDATE` and re-check active user status, availability, location freshness and capacity.
3. Insert the `ACTIVE` assignment.
4. Increment `riders.current_load` and update availability if the rider becomes full.
5. Update the order to `ASSIGNED`.
6. Commit all changes together; roll back on any failure.

The unique partial index remains the final database guard if two workers race. A retry must re-read durable assignment state rather than assuming that a prior job failed.

## 5. Deliberate Phase 1 boundaries

There is no dispatch algorithm, Redis integration, BullMQ worker, API implementation, event log, or status-transition service in this phase. Those layers must use this schema rather than bypassing PostgreSQL.
