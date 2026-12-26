import { PoolClient } from "pg";
import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

// Call only while holding the order row lock. Both retry causes share this budget.
export const scheduleRedispatch = async (
  client: PoolClient,
  orderId: string,
  roundKey: string,
  delaySeconds: number
): Promise<boolean> => {
  const result = await client.query(
    `INSERT INTO dispatch_outbox (order_id, event_type, payload, available_at)
     SELECT $1, 'ORDER_REDISPATCH', $2::jsonb,
            CURRENT_TIMESTAMP + ($3 * INTERVAL '1 second')
     WHERE (SELECT COUNT(*) FROM dispatch_outbox
            WHERE order_id = $1 AND event_type = 'ORDER_REDISPATCH') < 5
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [orderId, JSON.stringify({ orderId, roundKey }), delaySeconds]
  );
  return (result.rowCount ?? 0) > 0;
};

export const scheduleOrdersForAvailableRider = async (
  client: PoolClient,
  riderId: string
): Promise<number> => {
  const result = await client.query(
    `INSERT INTO dispatch_outbox (order_id, event_type, payload)
     SELECT orders.id, 'ORDER_REDISPATCH',
            jsonb_build_object(
              'orderId', orders.id,
              'roundKey',
              'rider-online-' || riders.id::text || '-' ||
                to_char(riders.last_location_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MI')
            )
     FROM orders
     INNER JOIN riders
       ON riders.id = $1
      AND riders.availability_status = 'AVAILABLE'
      AND riders.approved = TRUE
      AND riders.latest_latitude IS NOT NULL
      AND riders.latest_longitude IS NOT NULL
      AND riders.last_location_at >= clock_timestamp() - (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second')
      AND riders.current_load < riders.max_capacity
     INNER JOIN users
       ON users.id = riders.id
      AND users.is_active = TRUE
     WHERE orders.status = 'READY_FOR_DISPATCH'
       AND (orders.payment_status = 'PAID' OR NOT orders.payment_required)
       AND riders.current_load + orders.required_capacity <= riders.max_capacity
       AND NOT EXISTS (
         SELECT 1
         FROM dispatch_offers
         WHERE dispatch_offers.order_id = orders.id
           AND dispatch_offers.status IN ('PENDING', 'ACCEPTED')
       )
       AND NOT EXISTS (
         SELECT 1
         FROM assignments
         WHERE assignments.order_id = orders.id
           AND assignments.status = 'ACTIVE'
       )
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [riderId]
  );
  return result.rowCount ?? 0;
};
