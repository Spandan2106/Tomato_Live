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
}