-- Tomato Live PostgreSQL foundation
-- Source of truth for users, riders, orders and assignments.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL CHECK (btrim(name) <> ''),
    email VARCHAR(320) NOT NULL CHECK (position('@' IN email) > 1),
    role VARCHAR(20) NOT NULL CHECK (role IN ('CUSTOMER', 'RIDER')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX users_email_lower_uidx ON users (lower(email));
CREATE INDEX users_role_active_idx ON users (role, is_active);

CREATE TABLE riders (
    id UUID PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
    availability_status VARCHAR(20) NOT NULL DEFAULT 'OFFLINE'
        CHECK (availability_status IN ('AVAILABLE', 'BUSY', 'OFFLINE')),
    max_capacity NUMERIC(12, 3) NOT NULL CHECK (max_capacity > 0),
    current_load NUMERIC(12, 3) NOT NULL DEFAULT 0
        CHECK (current_load >= 0 AND current_load <= max_capacity),
    latest_latitude NUMERIC(9, 6),
    latest_longitude NUMERIC(9, 6),
    last_location_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT riders_location_pair_ck CHECK (
        (latest_latitude IS NULL AND latest_longitude IS NULL AND last_location_at IS NULL)
        OR (
            latest_latitude BETWEEN -90 AND 90
            AND latest_longitude BETWEEN -180 AND 180
            AND last_location_at IS NOT NULL
        )
    )
);

CREATE INDEX riders_availability_idx
    ON riders (availability_status, current_load, max_capacity);
CREATE INDEX riders_last_location_idx ON riders (last_location_at);

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status VARCHAR(30) NOT NULL DEFAULT 'CREATED'
        CHECK (status IN (
            'CREATED', 'READY_FOR_DISPATCH', 'ASSIGNED', 'PICKED_UP',
            'DELIVERED', 'CANCELLED'
        )),
    required_capacity NUMERIC(12, 3) NOT NULL CHECK (required_capacity > 0),
    delivery_latitude NUMERIC(9, 6) NOT NULL CHECK (delivery_latitude BETWEEN -90 AND 90),
    delivery_longitude NUMERIC(9, 6) NOT NULL CHECK (delivery_longitude BETWEEN -180 AND 180),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX orders_dispatch_queue_idx
    ON orders (status, created_at, id)
    WHERE status = 'READY_FOR_DISPATCH';
CREATE INDEX orders_customer_created_idx ON orders (customer_id, created_at DESC);

CREATE TABLE order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL CHECK (btrim(name) <> ''),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    capacity_units NUMERIC(12, 3) NOT NULL CHECK (capacity_units > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX order_items_order_idx ON order_items (order_id);

CREATE TABLE assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'COMPLETED', 'CANCELLED', 'REASSIGNED')),
    assigned_capacity NUMERIC(12, 3) NOT NULL CHECK (assigned_capacity > 0),
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT assignments_end_state_ck CHECK (
        (status = 'ACTIVE' AND ended_at IS NULL)
        OR (status <> 'ACTIVE' AND ended_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX assignments_one_active_order_uidx
    ON assignments (order_id)
    WHERE status = 'ACTIVE';
CREATE INDEX assignments_rider_status_idx ON assignments (rider_id, status);
CREATE INDEX assignments_order_history_idx ON assignments (order_id, assigned_at DESC);

CREATE TABLE rider_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
    latitude NUMERIC(9, 6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude NUMERIC(9, 6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    recorded_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX rider_locations_latest_idx
    ON rider_locations (rider_id, recorded_at DESC, received_at DESC);

CREATE TABLE dispatch_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    job_id VARCHAR(255) NOT NULL,
    attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
    status VARCHAR(20) NOT NULL
        CHECK (status IN ('STARTED', 'ASSIGNED', 'NO_RIDER', 'FAILED')),
    reason TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ,
    CONSTRAINT dispatch_attempt_completion_ck CHECK (
        (status = 'STARTED' AND completed_at IS NULL)
        OR (status <> 'STARTED' AND completed_at IS NOT NULL)
    ),
    CONSTRAINT dispatch_attempt_job_attempt_uidx UNIQUE (job_id, attempt_number)
);

CREATE INDEX dispatch_attempts_order_started_idx
    ON dispatch_attempts (order_id, started_at DESC);
CREATE INDEX dispatch_attempts_incomplete_idx
    ON dispatch_attempts (started_at)
    WHERE status = 'STARTED';

CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER riders_set_updated_at
BEFORE UPDATE ON riders
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER orders_set_updated_at
BEFORE UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER assignments_set_updated_at
BEFORE UPDATE ON assignments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
