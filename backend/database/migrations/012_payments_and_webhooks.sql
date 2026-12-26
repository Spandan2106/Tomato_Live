-- Payment records, webhook event idempotency, and payment-gated dispatch.
-- Existing rows in populated databases are left untouched; the check
-- constraint is added NOT VALID so new/updated rows must be paid before
-- moving beyond CREATED or CANCELLED.

BEGIN;

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'orders_payment_status_check'
          AND conrelid = 'orders'::regclass
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_payment_status_check
            CHECK (payment_status IN ('PENDING', 'PAID', 'FAILED'));
    END IF;
END;
$$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'orders_paid_at_check'
          AND conrelid = 'orders'::regclass
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_paid_at_check
            CHECK (
                (payment_status = 'PAID' AND paid_at IS NOT NULL)
                OR (payment_status <> 'PAID' AND paid_at IS NULL)
            ) NOT VALID;
    END IF;
END;
$$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'orders_paid_before_dispatch_ck'
          AND conrelid = 'orders'::regclass
    ) THEN
        ALTER TABLE orders
            ADD CONSTRAINT orders_paid_before_dispatch_ck
            CHECK (
                status IN ('CREATED', 'CANCELLED')
                OR payment_status = 'PAID'
            ) NOT VALID;
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS orders_unpaid_created_idx
    ON orders (payment_status, created_at)
    WHERE status = 'CREATED';

CREATE TABLE IF NOT EXISTS payment_webhook_events (
    event_id VARCHAR(255) PRIMARY KEY CHECK (btrim(event_id) <> ''),
    event_type VARCHAR(50) NOT NULL
        CHECK (event_type IN ('payment.succeeded', 'payment.failed')),
    order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) CHECK (amount > 0),
    payload_hash VARCHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PROCESSING'
        CHECK (status IN ('PROCESSING', 'PROCESSED')),
    response_body JSONB,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMPTZ,
    CONSTRAINT payment_webhook_events_processed_ck CHECK (
        (status = 'PROCESSING' AND processed_at IS NULL)
        OR (status = 'PROCESSED' AND processed_at IS NOT NULL AND response_body IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS payment_webhook_events_order_idx
    ON payment_webhook_events (order_id, received_at DESC);

CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    webhook_event_id VARCHAR(255) NOT NULL UNIQUE
        REFERENCES payment_webhook_events(event_id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
    status VARCHAR(20) NOT NULL
        CHECK (status IN ('SUCCEEDED', 'FAILED')),
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT payments_paid_at_ck CHECK (
        (status = 'SUCCEEDED' AND paid_at IS NOT NULL)
        OR (status = 'FAILED' AND paid_at IS NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS payments_one_succeeded_order_uidx
    ON payments (order_id)
    WHERE status = 'SUCCEEDED';

CREATE INDEX IF NOT EXISTS payments_order_created_idx
    ON payments (order_id, created_at DESC);

DROP TRIGGER IF EXISTS payments_set_updated_at ON payments;
CREATE TRIGGER payments_set_updated_at
BEFORE UPDATE ON payments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
