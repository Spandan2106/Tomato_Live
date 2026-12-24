CREATE TABLE dispatch_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    order_id UUID NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,

    event_type VARCHAR(50) NOT NULL
        CHECK (event_type IN ('ORDER_CREATED')),

    payload JSONB NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PUBLISHED')),

    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    available_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    published_at TIMESTAMPTZ,

    last_error TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT dispatch_outbox_publish_ck CHECK (
        (status = 'PENDING' AND published_at IS NULL)
        OR
        (status = 'PUBLISHED' AND published_at IS NOT NULL)
    ),

    CONSTRAINT dispatch_outbox_order_event_uidx
        UNIQUE (order_id, event_type)
);

CREATE INDEX dispatch_outbox_pending_idx
    ON dispatch_outbox (available_at, created_at)
    WHERE status = 'PENDING';
