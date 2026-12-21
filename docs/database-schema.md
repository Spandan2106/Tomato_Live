# Tomato Live — Database Schema Design

**Document status:** Initial logical design; not yet a migration  
**Database:** PostgreSQL

## 1. Design principles

- PostgreSQL is the source of truth for orders, riders and assignments.
- Use foreign keys for relational integrity.
- Store timestamps in UTC (`TIMESTAMPTZ`).
- Use transactions for assignment and capacity changes.
- Store money as integer minor units if pricing is later introduced; pricing is not part of the current core scope.
- Keep current operational state separate from historical events where useful.
- Add indexes based on actual query patterns and verify them with query plans.

## 2. Proposed entities

### 2.1 `users`

Represents customer and rider account identities.

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key |
| name | VARCHAR | Display name |
| email | VARCHAR | Unique; nullable only if another login identifier is used |
| role | VARCHAR / enum | CUSTOMER or RIDER |
| is_active | BOOLEAN | Account status |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

Authentication fields and password storage strategy will be finalized separately. Never store plaintext passwords.

### 2.2 `riders`

Rider-specific operational information.

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key; references users |
| availability_status | VARCHAR / enum | AVAILABLE, BUSY, OFFLINE |
| max_capacity | INTEGER / NUMERIC | Maximum supported load; unit must be defined |
| current_load | INTEGER / NUMERIC | Current committed load in the same unit |
| last_location_at | TIMESTAMPTZ | Freshness reference |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

Capacity must be checked and updated atomically during assignment. Do not rely only on a Redis value for capacity.

### 2.3 `orders`

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key |
| customer_id | UUID | Foreign key to users |
| status | VARCHAR / enum | CREATED, READY_FOR_DISPATCH, ASSIGNED, PICKED_UP, DELIVERED, CANCELLED, etc. |
| delivery_latitude | NUMERIC | Destination coordinate |
| delivery_longitude | NUMERIC | Destination coordinate |
| required_capacity | INTEGER / NUMERIC | Load required by this order |
| created_at | TIMESTAMPTZ | Creation time |
| updated_at | TIMESTAMPTZ | Last update |

The exact order lifecycle should be finalized against the assignment specification.

### 2.4 `order_items`

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key |
| order_id | UUID | Foreign key to orders |
| name | VARCHAR | Item name |
| quantity | INTEGER | Positive quantity |
| capacity_units | NUMERIC | Item's contribution to order load, if needed |

If the assignment only needs an order-level load, this table can be simplified. Do not invent a complex product catalogue without a requirement.

### 2.5 `assignments`

Stores assignment history and the current rider-order relationship.

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key |
| order_id | UUID | Foreign key to orders |
| rider_id | UUID | Foreign key to riders |
| status | VARCHAR / enum | ACTIVE, COMPLETED, CANCELLED, REASSIGNED |
| assigned_at | TIMESTAMPTZ | Assignment time |
| ended_at | TIMESTAMPTZ | Nullable |
| created_at | TIMESTAMPTZ | Record creation time |

**Critical invariant:** At most one active assignment may exist for an order. Implement this with a PostgreSQL partial unique index (or an equivalent safe design) and transactional application logic.

### 2.6 `rider_locations`

Optional durable location history.

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key |
| rider_id | UUID | Foreign key to riders |
| latitude | NUMERIC | Valid latitude |
| longitude | NUMERIC | Valid longitude |
| recorded_at | TIMESTAMPTZ | Time reported by rider |
| received_at | TIMESTAMPTZ | Server receive time |

Redis can hold the latest location for fast GEO lookup. Decide retention and write frequency before persisting every location update to PostgreSQL.

### 2.7 `dispatch_attempts`

Durable record of dispatch attempts and outcomes.

| Column | Suggested type | Notes |
|---|---|---|
| id | UUID | Primary key |
| order_id | UUID | Foreign key to orders |
| job_id | VARCHAR | BullMQ job identifier |
| attempt_number | INTEGER | Attempt count |
| status | VARCHAR / enum | STARTED, ASSIGNED, NO_RIDER, FAILED |
| reason | TEXT | Optional diagnostic reason |
| created_at | TIMESTAMPTZ | Attempt start |
| completed_at | TIMESTAMPTZ | Nullable |

This table is an application-level audit/recovery record; BullMQ itself maintains queue job state in Redis.

## 3. Relationships

- One user with the customer role can create many orders.
- One user with the rider role has one rider profile.
- One order can contain many order items.
- One order can have multiple historical assignment records, but at most one active assignment.
- One rider can have many historical assignments.
- One rider can have many location records.
- One order can have many dispatch attempts.

## 4. Important constraints and indexes

Initial candidates (final SQL will be written after the model is agreed):

- Unique index on normalized user email, if email is the unique login identifier.
- Foreign keys from orders to customers, assignments to orders/riders, and location records to riders.
- Check constraints for valid latitude/longitude ranges.
- Check constraints ensuring positive quantities and non-negative capacity/load.
- Check that `current_load <= max_capacity`.
- Partial unique index on `assignments(order_id)` where status is `ACTIVE`.
- Index on orders by status and creation time for dispatchable-order lookup.
- Index on assignments by rider and status.
- Index on rider location history by rider and recorded time if history is retained.

## 5. Assignment transaction (conceptual)

The implementation should perform the following atomically:

1. Lock the order row and confirm it is dispatchable and has no active assignment.
2. Lock the candidate rider row and re-check active/available status.
3. Verify `current_load + order.required_capacity <= max_capacity`.
4. Insert the active assignment.
5. Update rider load/availability and order status consistently.
6. Commit.

If any check fails, roll back and try another candidate where appropriate. The exact transaction and locking strategy must be tested under concurrent workers.

## 6. Open design questions

- What is the unit of rider capacity (number of parcels, weight, volume, or a defined abstract unit)?
- Can a rider carry multiple orders simultaneously?
- When is capacity released?
- Can an assignment be cancelled or reassigned, and what audit history is required?
- How long should rider location history be retained?
- Should dispatch attempts be stored in this table or in a more general order event log?

These questions must be resolved before writing the final migration.
