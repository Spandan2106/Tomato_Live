import { PoolClient } from "pg";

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
