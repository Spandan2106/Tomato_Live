import { PoolClient } from "pg";
import pool from "../../config/database";
import { findEligibleRiders } from "./rider-candidate.repository";
import { scheduleRedispatch } from "./redispatch.repository";
import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

export type DispatchResult =
  | { result: "SKIPPED" | "NO_RIDER"; offerCount: 0 }
  | { result: "OFFERS_CREATED"; offerCount: number };

// The order lock serializes dispatch, acceptance and expiration. Rider locks
// are acquired in UUID order before inserting offers.
export const processDispatch = async (
  orderId: string,
  jobId: string,
  attemptNumber: number
): Promise<DispatchResult> => {
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    const orderResult = await client.query(
      "SELECT status, payment_status, payment_required, required_capacity FROM orders WHERE id = $1 FOR UPDATE",
      [orderId]
    );
    const order = orderResult.rows[0];
    if (
      !order ||
      (order.payment_required && order.payment_status !== "PAID") ||
      !["CREATED", "READY_FOR_DISPATCH"].includes(order.status)
    ) {
      await client.query("COMMIT");
      return { result: "SKIPPED", offerCount: 0 };
    }

    const existing = await client.query(
      `SELECT 1 FROM dispatch_offers WHERE order_id = $1 AND status = 'PENDING'
       UNION ALL
       SELECT 1 FROM dispatch_attempts WHERE order_id = $1 AND job_id = $2
       LIMIT 1`,
      [orderId, jobId]
    );
    if (existing.rowCount) {
      await client.query("COMMIT");
      return { result: "SKIPPED", offerCount: 0 };
    }

    if (order.status === "CREATED") {
      await client.query(
        "UPDATE orders SET status = 'READY_FOR_DISPATCH' WHERE id = $1",
        [orderId]
      );
    }

    // Interrupted older implementations may have left attempts without offers.
    await client.query(
      `UPDATE dispatch_attempts SET status = 'FAILED', completed_at = CURRENT_TIMESTAMP,
       reason = 'Processing interrupted before offers were created'
       WHERE order_id = $1 AND status = 'STARTED'`,
      [orderId]
    );
    const attempt = await client.query(
      `INSERT INTO dispatch_attempts (order_id, job_id, attempt_number, status)
       VALUES ($1, $2, $3, 'STARTED') RETURNING id`,
      [orderId, jobId, attemptNumber]
    );

    const candidates = await findEligibleRiders(orderId, 5, client);
    const ids = candidates.map(candidate => candidate.rider_id);
    let eligible = new Set<string>();
    if (ids.length) {
      const locked = await client.query<{ id: string }>(
        `SELECT r.id
         FROM riders r
         INNER JOIN users rider_user ON rider_user.id = r.id
         WHERE r.id = ANY($1::uuid[])
           AND rider_user.is_active = TRUE
           AND r.approved = TRUE
           AND r.availability_status = 'AVAILABLE'
           AND r.latest_latitude IS NOT NULL
           AND r.latest_longitude IS NOT NULL
           AND r.last_location_at >= clock_timestamp() - (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second')
           AND r.current_load + $2::numeric <= r.max_capacity
         ORDER BY r.id
         FOR UPDATE OF r, rider_user`,
        [ids, order.required_capacity]
      );
      eligible = new Set(locked.rows.map(row => row.id));
    }

    let offerCount = 0;
    for (const id of ids) {
      if (!eligible.has(id)) continue;
      await client.query(
        `INSERT INTO dispatch_offers (order_id, rider_id, expires_at)
         VALUES ($1, $2, clock_timestamp() + INTERVAL '30 seconds')`,
        [orderId, id]
      );
      offerCount++;
      break;
    }
    if (!offerCount) {
      await client.query(
        `UPDATE dispatch_attempts SET status = 'NO_RIDER',
         reason = 'No eligible rider available', completed_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [attempt.rows[0].id]
      );
      const scheduled = await scheduleRedispatch(client, orderId, `no-rider-${jobId}`, 30);
      if (!scheduled) console.warn(`Automatic redispatch stopped for ${orderId}: limit reached or round already scheduled`);
    }
    // STARTED means the offer round is awaiting a rider response.
    await client.query("COMMIT");
    return offerCount
      ? { result: "OFFERS_CREATED", offerCount }
      : { result: "NO_RIDER", offerCount: 0 };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
