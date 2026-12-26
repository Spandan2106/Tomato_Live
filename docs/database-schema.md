# Tomato Live — PostgreSQL Database Schema

**Document status:** Current implementation  
**Database:** PostgreSQL  
**Migrations:** [`backend/database/migrations/`](../backend/database/migrations/) (001–009)

## 1. Design principles

- PostgreSQL is the source of truth for users, riders, orders, assignments, offers and durable dispatch state.
- All timestamps use `TIMESTAMPTZ` and default to the PostgreSQL server clock.
- UUIDs are generated with PostgreSQL's `pgcrypto` extension.
- Capacity is represented as a positive abstract numeric unit. `orders.required_capacity` is the authoritative amount reserved for an assignment; order items can describe how that amount was derived.
- Dispatch candidates are currently ranked with a PostgreSQL Haversine query; Redis is used by BullMQ for dispatch job transport.
- Queue state is not the source of truth. Outbox events and dispatch attempts are persisted in PostgreSQL.

## 2. Tables and relationships

### `users`

Stores customer, rider and administrator identities. `role` is constrained to `CUSTOMER`, `RIDER` or `ADMIN`; email uniqueness is case-insensitive through `users_email_lower_uidx`. Migration 007 adds `password_hash`, which the application writes for registrations and reads for login. Public registration creates customers only. Trusted operator provisioning creates administrators and riders.

### `riders`

Uses the user's UUID as both primary key and foreign key. It stores approval state, availability, maximum capacity, committed current load, and the latest durable location snapshot. New rider rows default to unapproved. Existing rider rows also receive the unapproved default when migration 009 adds the column and must be explicitly reviewed and approved by an operator. `current_load` must never be negative or exceed `max_capacity`. The latest snapshot is durable in PostgreSQL; rider location is not cached in Redis.

### `orders`

Belongs to one customer and stores destination coordinates, required capacity, and lifecycle status. The supported statuses are `CREATED`, `READY_FOR_DISPATCH`, `ASSIGNED`, `PICKED_UP`, `DELIVERED`, and `CANCELLED`.

### `order_items`

Stores the order's item/load breakdown. It is intentionally separate from the assignment quantity so the dispatch transaction has one stable value (`orders.required_capacity`) to reserve.

### `assignments`

Stores current and historical rider/order relationships. An order may have historical records, but the partial unique index `assignments_one_active_order_uidx` permits only one row with `status = 'ACTIVE'` for an order. `assigned_capacity` is a snapshot of the amount added to the rider's load. Completion or pre-pickup cancellation ends the assignment and releases this amount transactionally.

### `rider_locations`

Stores durable location history with both rider-reported time and server receive time.

### `dispatch_attempts`

Records dispatch job attempts and outcomes (`STARTED`, `ASSIGNED`, `NO_RIDER`, or `FAILED`). `(job_id, attempt_number)` is unique.

### `dispatch_offers`

Stores expiring rider offers and their response state. Partial unique indexes allow only one pending offer per order/rider and one accepted offer per order.

### `dispatch_outbox`

Stores order-created and redispatch events for reliable publication to BullMQ. Pending events are claimed in batches with `FOR UPDATE SKIP LOCKED`; publisher failures are retried.

### `idempotency_keys`

Stores each customer's order-creation key, request hash and replayable response. A unique constraint prevents duplicate orders for a key.

### `dispatch_job_failures`

Stores terminal BullMQ dispatch failures for operational inspection.

## 3. Important constraints and indexes

- Primary and foreign keys protect all entity relationships. Customer/order and rider/assignment deletes are restricted; order items and rider location history cascade with their parent.
- `CHECK` constraints validate names, roles, statuses, positive capacity/quantities, coordinate ranges, load bounds, and active/completed timestamp consistency.
- `users_email_lower_uidx` enforces case-insensitive email uniqueness.
- `orders_dispatch_queue_idx` accelerates lookup of ready-to-dispatch orders.
- `riders_availability_idx` supports filtering available riders by operational load fields; `riders_last_location_idx` supports freshness checks.
- `assignments_one_active_order_uidx` is the database-level duplicate-assignment guard.
- `dispatch_offers_one_pending_order_rider_uidx` and `dispatch_offers_one_accepted_order_uidx` guard offer uniqueness.
- `dispatch_offers_pending_expiry_idx` accelerates the expiration worker's frequent scan for due pending offers.
- `dispatch_outbox_redispatch_round_uidx` deduplicates redispatch rounds.
- `idempotency_keys` has a unique `(customer_id, idempotency_key)` constraint.
- `assignments_rider_status_idx` supports active-work and capacity queries by rider.
- Rider location, outbox, dispatch attempt and failure indexes support polling and recovery queries.

Migration 007 adds the nullable `users.password_hash` column required by registration/login. Migration 008 adds the partial index used by the offer-expiration poll. Migration 009 permits the `ADMIN` role and adds the rider approval flag.

## 4. Safe assignment transaction

Dispatch locks the order, selects the five nearest active, approved, available riders with fresh locations, then locks and revalidates rider and user rows before offering the order to the nearest still-eligible rider. A rider with a previous offer for the order is skipped on redispatch. Acceptance independently rechecks approval, activity, offer expiry, order state, location and capacity while holding order/rider locks. It then inserts the active assignment and increments load. Pickup changes the order state without releasing capacity. Delivery or eligible customer cancellation locks the order, assignment and rider, ends the assignment, updates order state and releases `assigned_capacity` in one transaction. The database partial unique index remains the final guard against duplicate active assignments.

Order creation, its idempotency record and the `ORDER_CREATED` outbox row commit together. The publisher claims pending outbox rows atomically and uses stable BullMQ job IDs so publication retries do not create duplicate dispatch jobs.

## 5. Current boundaries

- Rider candidate lookup currently uses PostgreSQL straight-line distance; no road-network or traffic routing is used.
- Assignment capacity is a numeric application unit; the business meaning must be agreed with the client.
- PostgreSQL schema constraints bound `current_load`, but the exact aggregate equality between load and all active assignment capacities is maintained by application transactions rather than a database trigger.
- The database migration adds `password_hash` as nullable to remain compatible with existing populated schemas. Login rejects accounts without a usable stored hash; production deployments should verify legacy accounts before migration rollout.
