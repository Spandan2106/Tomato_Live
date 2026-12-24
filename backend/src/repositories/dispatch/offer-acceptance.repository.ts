
import { PoolClient } from "pg";
import pool from "../../config/database";

export type AcceptOfferResult =
  | "ACCEPTED"
  | "OFFER_NOT_FOUND"
  | "OFFER_EXPIRED"
  | "OFFER_ALREADY_PROCESSED"
  | "ORDER_NOT_AVAILABLE"
  | "RIDER_NOT_AVAILABLE"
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
      `SELECT id, status, required_capacity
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
      `SELECT id, availability_status, current_load,
              max_capacity, last_location_at
       FROM riders
       WHERE id = $1
       FOR UPDATE`,
      [riderId]
    );

    if (riderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "RIDER_NOT_AVAILABLE";
    }

    const rider = riderResult.rows[0];

    const offerResult = await client.query(
      `SELECT id, status, expires_at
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

    if (new Date(offer.expires_at).getTime() <= Date.now()) {
      await client.query(
        `UPDATE dispatch_offers
         SET status = 'EXPIRED',
             responded_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [offerId]
      );

      await client.query("COMMIT");
      return "OFFER_EXPIRED";
    }

    if (order.status !== "READY_FOR_DISPATCH") {
      await client.query("ROLLBACK");
      return "ORDER_NOT_AVAILABLE";
    }

    if (
      rider.availability_status !== "AVAILABLE" ||
      !rider.last_location_at ||
      new Date(rider.last_location_at).getTime() <
        Date.now() - 5 * 60 * 1000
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
