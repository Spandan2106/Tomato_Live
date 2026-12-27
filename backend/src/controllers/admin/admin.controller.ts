import { Request, Response } from "express";
import pool from "../../config/database";
import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

export const listAdminOrders = async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT o.id, o.status, o.required_capacity AS "requiredCapacity",
              o.total_amount AS "totalAmount", o.created_at AS "createdAt",
              u.id AS "customerId", u.name AS "customerName", u.email AS "customerEmail"
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       ORDER BY o.created_at DESC
       LIMIT 100`
    );
    res.status(200).json({ success: true, data: result.rows });
  } catch (error) {
    console.error("Admin order list error:", error);
    res.status(500).json({ success: false, message: "Unable to retrieve orders" });
  }
};

export const listAdminRiders = async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.is_active AS "isActive",
              r.approved, r.availability_status AS "availabilityStatus",
              r.max_capacity AS "maxCapacity", r.current_load AS "currentLoad",
              r.latest_latitude AS "latestLatitude", r.latest_longitude AS "latestLongitude",
              (r.last_location_at IS NOT NULL
               AND r.last_location_at >= clock_timestamp() -
                 (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second'))
                AS "locationFresh"
       FROM users u
       JOIN riders r ON r.id = u.id
       WHERE u.role = 'RIDER'
       ORDER BY u.created_at DESC
       LIMIT 200`
    );
    res.status(200).json({ success: true, data: result.rows });
  } catch (error) {
    console.error("Admin rider list error:", error);
    res.status(500).json({ success: false, message: "Unable to retrieve riders" });
  }
};

export const getAdminAnalytics = async (_req: Request, res: Response) => {
  try {
    const [orderSummary, riderSummary, ordersByStatus, dailyOrders] =
      await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS "totalOrders",
                  COUNT(*) FILTER (
                    WHERE status NOT IN ('DELIVERED', 'CANCELLED')
                  )::int AS "activeOrders",
                  COUNT(*) FILTER (WHERE status = 'DELIVERED')::int
                    AS "deliveredOrders",
                  COUNT(*) FILTER (WHERE status = 'CANCELLED')::int
                    AS "cancelledOrders",
                  COALESCE(
                    SUM(total_amount) FILTER (
                      WHERE status = 'DELIVERED' AND payment_status = 'PAID'
                    ),
                    0
                  )::text AS "deliveredOrderValue"
           FROM orders`
        ),
        pool.query(
          `SELECT COUNT(*)::int AS "totalRiders",
                  COUNT(*) FILTER (WHERE riders.approved)::int
                    AS "approvedRiders",
                  COUNT(*) FILTER (
                    WHERE riders.approved
                      AND riders.availability_status = 'AVAILABLE'
                      AND users.is_active
                      AND riders.last_location_at >= clock_timestamp() -
                        (${RIDER_LOCATION_FRESHNESS_SECONDS} * INTERVAL '1 second')
                  )::int AS "availableRiders"
           FROM riders
           INNER JOIN users ON users.id = riders.id
           WHERE users.role = 'RIDER'`
        ),
        pool.query(
          `SELECT status, COUNT(*)::int AS count
           FROM orders
           GROUP BY status
           ORDER BY status`
        ),
        pool.query(
          `SELECT to_char(days.day, 'YYYY-MM-DD') AS date,
                  COUNT(orders.id)::int AS count,
                  COALESCE(SUM(orders.total_amount), 0)::text AS "orderValue"
           FROM generate_series(
             CURRENT_DATE - 6,
             CURRENT_DATE,
             INTERVAL '1 day'
           ) AS days(day)
           LEFT JOIN orders
             ON orders.created_at >= days.day
            AND orders.created_at < days.day + INTERVAL '1 day'
           GROUP BY days.day
           ORDER BY days.day`
        )
      ]);

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          ...orderSummary.rows[0],
          ...riderSummary.rows[0]
        },
        ordersByStatus: ordersByStatus.rows,
        dailyOrders: dailyOrders.rows
      }
    });
  } catch (error) {
    console.error("Admin analytics error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve analytics"
    });
  }
};

export const approveRider = async (req: Request, res: Response) => {
  try {
    const riderId = req.params.id;
    const result = await pool.query(
      `UPDATE riders r
       SET approved = TRUE
       FROM users u
       WHERE r.id = u.id AND u.role = 'RIDER' AND r.id = $1
       RETURNING r.id`,
      [riderId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Rider not found" });
    }
    return res.status(200).json({ success: true, data: { id: result.rows[0].id, approved: true } });
  } catch (error) {
    console.error("Admin rider approval error:", error);
    return res.status(500).json({ success: false, message: "Unable to approve rider" });
  }
};
