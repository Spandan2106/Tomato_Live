CREATE INDEX IF NOT EXISTS dispatch_offers_pending_expiry_idx
    ON dispatch_offers (expires_at, order_id)
    WHERE status = 'PENDING';
