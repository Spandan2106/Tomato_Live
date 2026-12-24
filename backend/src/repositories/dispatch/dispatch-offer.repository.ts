
import { PoolClient } from "pg";
import pool from "../../config/database";

export interface CreatedDispatchOffer {
  id: string;
  rider_id: string;
}

export const createDispatchOffers = async (
  orderId: string,
  candidateRiderIds: string[]
): Promise<CreatedDispatchOffer[]> => {
  if (candidateRiderIds.length === 0) return [];

  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query(
      `SELECT id, status, required_capacity
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId]
    );

    if (
      orderResult.rowCount === 0 ||
      orderResult.rows[0].status !== "READY_FOR_DISPATCH"
    ) {
      await client.query("ROLLBACK");
      return [];
    }

    const order = orderResult.rows[0];

    const existingAccepted = await client.query(
      `SELECT id
       FROM dispatch_offers
       WHERE order_id = $1
         AND status = 'ACCEPTED'
       LIMIT 1`,
      [orderId]
    );

    if (existingAccepted.rowCount! > 0) {
      await client.query("ROLLBACK");
      return [];
    }

    const ridersResult = await client.query(
      `SELECT id, current_load, max_capacity
       FROM riders
       WHERE id = ANY($1::uuid[])
         AND availability_status = 'AVAILABLE'
         AND last_location_at >= CURRENT_TIMESTAMP - INTERVAL '5 minutes'
       ORDER BY id
       FOR UPDATE`,
      [candidateRiderIds]
    );

    const eligibleIds = new Set<string>();

    for (const rider of ridersResult.rows) {
      if (
        Number(rider.current_load) +
          Number(order.required_capacity) <=
        Number(rider.max_capacity)
      ) {
        eligibleIds.add(rider.id);
      }
    }

    const createdOffers: CreatedDispatchOffer[] = [];

    // Preserve nearest-rider ordering from the candidate query.
    for (const riderId of candidateRiderIds) {
      if (!eligibleIds.has(riderId)) continue;

      const result = await client.query(
        `INSERT INTO dispatch_offers (
           order_id,
           rider_id,
           expires_at
         )
         VALUES (
           $1,
           $2,
           CURRENT_TIMESTAMP + INTERVAL '30 seconds'
         )
         ON CONFLICT (order_id, rider_id)
           WHERE status = 'PENDING'
         DO NOTHING
         RETURNING id, rider_id`,
        [orderId, riderId]
      );

      if (result.rows.length > 0) {
        createdOffers.push(result.rows[0]);
      }
    }

    await client.query("COMMIT");

    return createdOffers;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

export const markDispatchAttemptNoRider = async (
  jobId: string,
  attemptNumber: number
): Promise<void> => {
  await pool.query(
    `UPDATE dispatch_attempts
     SET status = 'NO_RIDER',
         reason = 'No eligible rider available',
         completed_at = CURRENT_TIMESTAMP
     WHERE job_id = $1
       AND attempt_number = $2
       AND status = 'STARTED'`,
    [jobId, attemptNumber]
  );
};

export const scheduleNoRiderRedispatch = async (
  orderId: string,
  jobId: string
): Promise<boolean> => {
  const result = await pool.query(
    `
    WITH retry_count AS (
      SELECT COUNT(*) AS total
      FROM dispatch_outbox
      WHERE order_id = $1
        AND event_type = 'ORDER_REDISPATCH'
        AND payload->>'roundKey' LIKE 'no-rider-%'
    )
    INSERT INTO dispatch_outbox (
      order_id,
      event_type,
      payload,
      available_at
    )
    SELECT
      $1,
      'ORDER_REDISPATCH',
      $2::jsonb,
      CURRENT_TIMESTAMP + INTERVAL '30 seconds'
    FROM retry_count
    WHERE total < 5
    ON CONFLICT DO NOTHING
    RETURNING id
    `,
    [
      orderId,
      JSON.stringify({
        orderId,
        roundKey: `no-rider-${jobId}`
      })
    ]
  );

  return (result.rowCount ?? 0) > 0;
};