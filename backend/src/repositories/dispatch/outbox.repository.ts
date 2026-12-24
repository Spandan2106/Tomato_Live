import pool from "../../config/database";

export interface OutboxEvent {
  id: string;
  order_id: string;
  event_type: string;
  attempts: number;
}

export async function claimPendingOutboxEvents(
  batchSize: number
): Promise<OutboxEvent[]> {
  const result = await pool.query<OutboxEvent>(
    `
    WITH claimed AS (
      SELECT id
      FROM dispatch_outbox
      WHERE status = 'PENDING'
        AND available_at <= CURRENT_TIMESTAMP
      ORDER BY created_at ASC
      LIMIT $1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE dispatch_outbox AS event
    SET
      attempts = event.attempts + 1,
      available_at = CURRENT_TIMESTAMP + INTERVAL '60 seconds'
    FROM claimed
    WHERE event.id = claimed.id
    RETURNING
      event.id,
      event.order_id,
      event.event_type,
      event.attempts
    `,
    [batchSize]
  );

  return result.rows;
}

export async function markOutboxEventPublished(
  outboxId: string,
  claimAttempt: number
): Promise<void> {
  await pool.query(
    `
    UPDATE dispatch_outbox
    SET
      status = 'PUBLISHED',
      published_at = CURRENT_TIMESTAMP,
      last_error = NULL
    WHERE id = $1 AND attempts = $2
      AND status = 'PENDING'
    `,
    [outboxId, claimAttempt]
  );
}

export async function scheduleOutboxRetry(
  outboxId: string,
  retryDelayMs: number,
  errorMessage: string,
  claimAttempt: number
): Promise<void> {
  await pool.query(
    `
    UPDATE dispatch_outbox
    SET
      available_at = CURRENT_TIMESTAMP + ($2 * INTERVAL '1 millisecond'),
      last_error = $3
    WHERE id = $1 AND attempts = $4
      AND status = 'PENDING'
    `,
    [outboxId, retryDelayMs, errorMessage.slice(0, 2000), claimAttempt]
  );
}
