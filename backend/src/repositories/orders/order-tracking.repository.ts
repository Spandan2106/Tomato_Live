import pool from "../../config/database";

export interface TrackingOrderRequest {
  orderId: string;
  customerId: string;
}

export interface TrackingOrderRow {
  order_id: string;
  order_status: string;
  delivery_latitude: string | number;
  delivery_longitude: string | number;
  rider_id: string | null;
  rider_name: string | null;
  rider_availability: string | null;
  latest_latitude: string | number | null;
  latest_longitude: string | number | null;
  last_location_at: Date | string | null;
}

export const getTrackingOrders = async (
  requestedOrders: TrackingOrderRequest[]
): Promise<TrackingOrderRow[]> => {
  if (requestedOrders.length === 0) {
    return [];
  }

  const result = await pool.query<TrackingOrderRow>(
    `SELECT
       orders.id AS order_id,
       orders.status AS order_status,
       orders.delivery_latitude,
       orders.delivery_longitude,
       rider.id AS rider_id,
       rider_user.name AS rider_name,
       rider.availability_status AS rider_availability,
       rider.latest_latitude,
       rider.latest_longitude,
       rider.last_location_at
     FROM unnest($1::uuid[], $2::uuid[])
       AS requested(order_id, customer_id)
     INNER JOIN orders
       ON orders.id = requested.order_id
      AND orders.customer_id = requested.customer_id
     LEFT JOIN assignments
       ON assignments.order_id = orders.id
      AND assignments.status = 'ACTIVE'
     LEFT JOIN riders AS rider
       ON rider.id = assignments.rider_id
     LEFT JOIN users AS rider_user
       ON rider_user.id = rider.id`,
    [
      requestedOrders.map(order => order.orderId),
      requestedOrders.map(order => order.customerId)
    ]
  );

  return result.rows;
};
