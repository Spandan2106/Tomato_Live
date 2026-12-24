import pool from "../../config/database";

export interface OutboxEvent {
  id: string;
  order_id: string;
  event_type: string;
  attempts: number;
}

export interface TerminalDispatchFailure {
  jobId: string;
  outboxId: string | null;
  orderId: string | null;
  attempts: number;
  reason: string;
  stack: string | null;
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

export async function recordTerminalDispatchFailure(
  failure: TerminalDispatchFailure
): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO dispatch_job_failures (
         job_id, outbox_id, order_id, attempts, failure_reason, failure_stack
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (job_id) DO UPDATE SET
         outbox_id = EXCLUDED.outbox_id,
         order_id = EXCLUDED.order_id,
         attempts = GREATEST(dispatch_job_failures.attempts, EXCLUDED.attempts),
         failure_reason = EXCLUDED.failure_reason,
         failure_stack = EXCLUDED.failure_stack,
         failed_at = CURRENT_TIMESTAMP`,
      [
        failure.jobId,
        failure.outboxId,
        failure.orderId,
        failure.attempts,
        failure.reason.slice(0, 2000),
        failure.stack?.slice(0, 8000) ?? null
      ]
    );

    if (failure.outboxId) {
      await client.query(
        `UPDATE dispatch_outbox
         SET status = 'FAILED',
             published_at = COALESCE(published_at, CURRENT_TIMESTAMP)
         WHERE id::text = $1
           AND ($2::text IS NULL OR order_id::text = $2)
           AND event_type IN ('ORDER_CREATED', 'ORDER_REDISPATCH')
           AND status IN ('PENDING', 'PUBLISHED', 'FAILED')`,
        [failure.outboxId, failure.orderId]
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
