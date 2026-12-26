
import pool from "../../config/database";
import { PoolClient } from "pg";
import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

export interface EligibleRider {
  rider_id: string;
  distance_km: number;
}

export const findEligibleRiders = async (
  orderId: string,
  limit: number = 5,
  client?: PoolClient
): Promise<EligibleRider[]> => {
  const result = await (client ?? pool).query(
    `
    SELECT
      r.id AS rider_id,

      (
        2 * 6371 * ASIN(
          SQRT(
            LEAST(
              1,
              POWER(
                SIN(RADIANS(
                  r.latest_latitude - o.delivery_latitude
                ) / 2),
                2
              )
              +
              COS(RADIANS(o.delivery_latitude))
              * COS(RADIANS(r.latest_latitude))
              * POWER(
                  SIN(RADIANS(
                    r.latest_longitude - o.delivery_longitude
                  ) / 2),
                  2
                )
            )
          )
        )
      ) AS distance_km

    FROM riders r
    INNER JOIN users rider_user
      ON rider_user.id = r.id
     AND rider_user.is_active = TRUE
     AND r.approved = TRUE
    CROSS JOIN orders o

    WHERE o.id = $1
      AND o.status = 'READY_FOR_DISPATCH'
      AND (o.payment_status = 'PAID' OR NOT o.payment_required)
      AND r.availability_status = 'AVAILABLE'
      AND r.latest_latitude IS NOT NULL
      AND r.latest_longitude IS NOT NULL
      AND r.last_location_at >= CURRENT_TIMESTAMP - (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second')
      AND r.current_load + o.required_capacity <= r.max_capacity

      AND NOT EXISTS (
        SELECT 1
        FROM dispatch_offers offer
        WHERE offer.order_id = o.id
          AND offer.rider_id = r.id
      )

    ORDER BY distance_km ASC, r.id ASC
    LIMIT $2
    `,
    [orderId, limit]
  );

  return result.rows.map((row) => ({
    rider_id: row.rider_id,
    distance_km: Number(row.distance_km)
  }));
};
