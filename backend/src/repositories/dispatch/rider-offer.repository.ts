import pool from "../../config/database";

export const getPendingRiderOffers = async (riderId: string) => {
  const result = await pool.query(
    `
    SELECT
      offer.id AS offer_id,
      offer.order_id,
      offer.expires_at,
      offer.created_at,
      orders.required_capacity,
      orders.delivery_latitude,
      orders.delivery_longitude
    FROM dispatch_offers offer
    INNER JOIN orders
      ON orders.id = offer.order_id
    WHERE offer.rider_id = $1
      AND offer.status = 'PENDING'
      AND offer.expires_at > CURRENT_TIMESTAMP
      AND orders.status = 'READY_FOR_DISPATCH'
      AND (orders.payment_status = 'PAID' OR NOT orders.payment_required)
    ORDER BY offer.created_at ASC
    `,
    [riderId]
  );

  return result.rows;
};