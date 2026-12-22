
import jwt from "jsonwebtoken";
import { JwtPayload } from "../types/auth.types";

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is not configured in environment variables");
}

export const generateAccessToken = (
  payload: JwtPayload
): string => {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: "1d"
  });
};

export const verifyAccessToken = (
  token: string
): JwtPayload => {
  return jwt.verify(token, JWT_SECRET) as JwtPayload;
};
