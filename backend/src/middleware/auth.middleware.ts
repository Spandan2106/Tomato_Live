
import { Request, Response, NextFunction } from "express";
import pool from "../config/database";
import { verifyAccessToken } from "../utils/jwt.utils";
import {
  AuthenticatedUser,
  JwtPayload,
  UserRole
} from "../types/auth.types";

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  let payload: JwtPayload;
  try {
    const authorization = req.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token required"
      });
    }

    const token = authorization.split(" ")[1];
    payload = verifyAccessToken(token);
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token"
    });
  }

  try {
    const result = await pool.query<{
      id: string;
      name: string;
      email: string;
      role: UserRole;
      is_active: boolean;
    }>(
      `SELECT id, name, email, role, is_active
      `SELECT users.id, users.name, users.email, users.role, users.is_active,
              riders.approved AS rider_approved
       FROM users
       LEFT JOIN riders ON riders.id = users.id
       WHERE users.id = $1`,
      [payload.userId]
    );
    const user = result.rows[0];

    if (!user || !user.is_active || user.role !== payload.role) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token"
      });
    }

    if (user.role === "RIDER" && user.rider_approved !== true) {
      return res.status(403).json({
        success: false,
        message: "Rider account is pending approval"
      });
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    };
  } catch (error) {
    console.error("Authentication user lookup failed:", error);
    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable"
    });
  }

  return next();
};
