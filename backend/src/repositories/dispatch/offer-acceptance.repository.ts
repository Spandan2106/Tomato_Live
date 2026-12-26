
import { PoolClient } from "pg";
import pool from "../../config/database";
import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

export type AcceptOfferResult =
  | "ACCEPTED"
  | "OFFER_NOT_FOUND"
  | "OFFER_EXPIRED"
  | "OFFER_ALREADY_PROCESSED"
  | "ORDER_NOT_AVAILABLE"
  | "RIDER_NOT_AVAILABLE"
  | "RIDER_INACTIVE"
  | "RIDER_NOT_APPROVED"
  | "INSUFFICIENT_CAPACITY";

export const acceptDispatchOffer = async (
  offerId: string,
  riderId: string
): Promise<AcceptOfferResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock the order first to serialize competing acceptances.
    const offerOrderResult = await client.query(
      `SELECT order_id
       FROM dispatch_offers
       WHERE id = $1 AND rider_id = $2`,
      [offerId, riderId]
    );

    if (offerOrderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "OFFER_NOT_FOUND";
    }

    const orderId = offerOrderResult.rows[0].order_id;

    const orderResult = await client.query(
      `SELECT id, status, payment_status, payment_required, required_capacity
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId]
    );

    if (orderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "ORDER_NOT_AVAILABLE";
    }

    const order = orderResult.rows[0];

    // Lock the rider to protect capacity against concurrent updates.
    const riderResult = await client.query(
      `SELECT riders.id, riders.availability_status, riders.current_load,
              riders.max_capacity, riders.approved, users.is_active,
              (latest_latitude IS NOT NULL AND latest_longitude IS NOT NULL
               AND last_location_at >= clock_timestamp() - (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second')) AS location_fresh
       FROM riders
       INNER JOIN users ON users.id = riders.id
       WHERE riders.id = $1
       FOR UPDATE OF riders, users`,
      [riderId]
    );

    if (riderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_AVAILABLE";
    }

    const rider = riderResult.rows[0];
    if (!rider.is_active) {
      await client.query("ROLLBACK");
      return "RIDER_INACTIVE";
    }

    if (!rider.approved) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_APPROVED";
    }

    const offerResult = await client.query(
      `SELECT id, status, expires_at <= clock_timestamp() AS expired
       FROM dispatch_offers
       WHERE id = $1
         AND order_id = $2
         AND rider_id = $3
       FOR UPDATE`,
      [offerId, orderId, riderId]
    );

    if (offerResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "OFFER_NOT_FOUND";
    }

    const offer = offerResult.rows[0];

    if (offer.status !== "PENDING") {
      await client.query("ROLLBACK");
      return "OFFER_ALREADY_PROCESSED";
    }

    if (offer.expired) {
      // Leave expiration and redispatch to the expiration transaction.
      await client.query("ROLLBACK");
      return "OFFER_EXPIRED";
    }

    if (
      order.status !== "READY_FOR_DISPATCH" ||
      (order.payment_required && order.payment_status !== "PAID")
    ) {
      await client.query("ROLLBACK");
      return "ORDER_NOT_AVAILABLE";
    }

    if (
      rider.availability_status !== "AVAILABLE" ||
      !rider.location_fresh
    ) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_AVAILABLE";
    }

    const requiredCapacity = Number(order.required_capacity);
    const currentLoad = Number(rider.current_load);
    const maxCapacity = Number(rider.max_capacity);

    if (currentLoad + requiredCapacity > maxCapacity) {
      await client.query("ROLLBACK");
      return "INSUFFICIENT_CAPACITY";
    }

    // Create the assignment inside the same transaction.
    await client.query(
      `INSERT INTO assignments (
         order_id,
         rider_id,
         status,
         assigned_capacity
       )
       VALUES ($1, $2, 'ACTIVE', $3)`,
      [orderId, riderId, requiredCapacity]
    );

    await client.query(
      `UPDATE riders
       SET current_load = current_load + $1,
           availability_status = CASE
             WHEN current_load + $1 >= max_capacity THEN 'BUSY'
             ELSE 'AVAILABLE'
           END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [requiredCapacity, riderId]
    );

    await client.query(
      `UPDATE orders
       SET status = 'ASSIGNED',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [orderId]
    );

    await client.query(
      `UPDATE dispatch_offers
       SET status = CASE
             WHEN id = $1 THEN 'ACCEPTED'
             ELSE 'CANCELLED'
           END,
           responded_at = CURRENT_TIMESTAMP
       WHERE order_id = $2
         AND status = 'PENDING'`,
      [offerId, orderId]
    );

    await client.query(
      `UPDATE dispatch_attempts
       SET status = 'ASSIGNED',
           completed_at = CURRENT_TIMESTAMP,
           reason = NULL
       WHERE order_id = $1
         AND status = 'STARTED'
         AND id = (
           SELECT id
           FROM dispatch_attempts
           WHERE order_id = $1
             AND status = 'STARTED'
           ORDER BY started_at DESC
           LIMIT 1
         )`,
      [orderId]
    );

    await client.query("COMMIT");

    return "ACCEPTED";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
