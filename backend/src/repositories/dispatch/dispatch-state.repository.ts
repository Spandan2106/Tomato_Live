import pool from "../../config/database";

export interface DispatchState {
  orderStatus: string | null;
  pendingOffers: number;
  acceptedOffers: number;
}

export const getDispatchState = async (
  orderId: string
): Promise<DispatchState> => {
  const result = await pool.query(
    `
    SELECT
      o.status AS order_status,

      COUNT(*) FILTER (
        WHERE d.status = 'PENDING'
          AND d.expires_at > CURRENT_TIMESTAMP
      ) AS pending_offers,

      COUNT(*) FILTER (
        WHERE d.status = 'ACCEPTED'
      ) AS accepted_offers

    FROM orders o
    LEFT JOIN dispatch_offers d
      ON d.order_id = o.id

    WHERE o.id = $1

    GROUP BY o.id, o.status
    `,
    [orderId]
  );

  if (result.rowCount === 0) {
    return {
      orderStatus: null,
      pendingOffers: 0,
      acceptedOffers: 0
    };
  }

  const row = result.rows[0];

  return {
    orderStatus: row.order_status,
    pendingOffers: Number(row.pending_offers),
    acceptedOffers: Number(row.accepted_offers)
  };
};