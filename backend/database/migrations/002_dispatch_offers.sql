CREATE TABLE dispatch_offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    order_id UUID NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,

    rider_id UUID NOT NULL
        REFERENCES riders(id) ON DELETE RESTRICT,

    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN (
            'PENDING',
            'ACCEPTED',
            'DECLINED',
            'EXPIRED',
            'CANCELLED'
        )),

    expires_at TIMESTAMPTZ NOT NULL,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT dispatch_offer_response_ck CHECK (
        (status = 'PENDING' AND responded_at IS NULL)
        OR
        (status <> 'PENDING' AND responded_at IS NOT NULL)
    ),

    CONSTRAINT dispatch_offer_expiry_ck CHECK (
        expires_at > created_at
    )
);

CREATE UNIQUE INDEX dispatch_offers_one_pending_order_rider_uidx
    ON dispatch_offers (order_id, rider_id)
    WHERE status = 'PENDING';

CREATE UNIQUE INDEX dispatch_offers_one_accepted_order_uidx
    ON dispatch_offers (order_id)
    WHERE status = 'ACCEPTED';

CREATE INDEX dispatch_offers_rider_status_expiry_idx
    ON dispatch_offers (rider_id, status, expires_at);

CREATE INDEX dispatch_offers_order_status_idx
    ON dispatch_offers (order_id, status, created_at DESC);
