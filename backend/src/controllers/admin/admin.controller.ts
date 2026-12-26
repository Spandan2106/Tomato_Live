import { Request, Response } from "express";
import pool from "../../config/database";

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
              r.latest_latitude AS "latestLatitude", r.latest_longitude AS "latestLongitude"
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
