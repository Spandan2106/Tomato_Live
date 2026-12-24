BEGIN;

ALTER TABLE dispatch_outbox
DROP CONSTRAINT IF EXISTS dispatch_outbox_status_check;

ALTER TABLE dispatch_outbox
ADD CONSTRAINT dispatch_outbox_status_check
CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED'));

ALTER TABLE dispatch_outbox
DROP CONSTRAINT IF EXISTS dispatch_outbox_publish_ck;

ALTER TABLE dispatch_outbox
ADD CONSTRAINT dispatch_outbox_publish_ck
CHECK (
    (status = 'PENDING' AND published_at IS NULL)
    OR
    (status IN ('PUBLISHED', 'FAILED') AND published_at IS NOT NULL)
);

CREATE TABLE dispatch_job_failures (
    job_id VARCHAR(255) PRIMARY KEY,
    outbox_id TEXT,
    order_id TEXT,
    attempts INTEGER NOT NULL CHECK (attempts >= 0),
    failure_reason TEXT NOT NULL,
    failure_stack TEXT,
    failed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX dispatch_job_failures_order_failed_idx
    ON dispatch_job_failures (order_id, failed_at DESC);

COMMIT;
