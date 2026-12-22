
import { Request, Response } from "express";
import pool from "../config/database";

export const getCurrentUser = async (
  req: Request,
  res: Response
) => {
  try {
    const userId = req.user?.id;

    const result = await pool.query(
      `SELECT id, name, email, role, is_active, created_at
       FROM users
       WHERE id = $1`,
      [userId]
    );

    if (result.rows.length === 0 || !result.rows[0].is_active) {
      return res.status(401).json({
        success: false,
        message: "User account is unavailable"
      });
    }

    return res.status(200).json({
      success: true,
      data: result.rows[0]
    });
  } catch (error) {
    console.error("Get current user error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve user profile"
    });
  }
};
