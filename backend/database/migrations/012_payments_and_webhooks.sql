-- Payment records, webhook event idempotency, and payment-gated dispatch.
--
-- Legacy compatibility decision:
-- Existing orders created before migration 012 that are already beyond
-- CREATED (READY_FOR_DISPATCH, ASSIGNED, PICKED_UP, or DELIVERED) with
-- payment_status = 'PENDING', paid_at IS NULL, and no payments row are marked
-- payment_required = FALSE instead of being fabricated as PAID. Their
-- payment_status remains PENDING and paid_at remains NULL, while future status
-- transitions remain valid. Pre-existing CREATED orders stay payment_required =
-- TRUE, and every newly created order defaults to payment_required = TRUE.

BEGIN;

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS payment_required BOOLEAN NOT NULL DEFAULT TRUE;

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

-- Disable the immutability trigger during idempotent backfill (e.g. if re-run
-- after an earlier draft of migration 012), then recreate it below.
DROP TRIGGER IF EXISTS orders_payment_required_immutable ON orders;

-- Exempt only pre-payment orders already past CREATED with no payment record.
UPDATE orders
SET payment_required = FALSE
WHERE payment_required = TRUE
  AND payment_status = 'PENDING'
  AND paid_at IS NULL
  AND status IN ('READY_FOR_DISPATCH', 'ASSIGNED', 'PICKED_UP', 'DELIVERED')
  AND NOT EXISTS (
      SELECT 1
      FROM payments
      WHERE payments.order_id = orders.id
  );

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_paid_at_check;
ALTER TABLE orders
    ADD CONSTRAINT orders_paid_at_check
    CHECK (
        (payment_status = 'PAID' AND paid_at IS NOT NULL)
        OR (payment_status <> 'PAID' AND paid_at IS NULL)
    );

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_paid_before_dispatch_ck;
ALTER TABLE orders
    ADD CONSTRAINT orders_paid_before_dispatch_ck
    CHECK (
        NOT payment_required
        OR status IN ('CREATED', 'CANCELLED')
        OR payment_status = 'PAID'
    );

-- Prevent new or active orders from disabling payment_required after creation.
CREATE OR REPLACE FUNCTION enforce_order_payment_required_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.payment_required = TRUE AND NEW.payment_required = FALSE THEN
        RAISE EXCEPTION 'payment_required cannot be disabled after order creation'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER orders_payment_required_immutable
BEFORE UPDATE OF payment_required ON orders
FOR EACH ROW EXECUTE FUNCTION enforce_order_payment_required_immutable();

COMMIT;
