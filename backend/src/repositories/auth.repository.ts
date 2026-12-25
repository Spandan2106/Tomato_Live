
import { randomUUID } from "crypto";
import { PoolClient } from "pg";
import pool from "../config/database";
import { UserRole } from "../types/auth.types";

interface CreateUserData {
  name: string;
  email: string;
  passwordHash: string;
  role: "CUSTOMER" | "RIDER";
  maxCapacity?: number;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  password_hash: string | null;
  is_active: boolean;
}

export const createUser = async (data: CreateUserData) => {
  const client: PoolClient = await pool.connect();
  const userId = randomUUID();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      `INSERT INTO users
       (id, name, email, role, is_active, password_hash)
       VALUES ($1, $2, $3, $4, TRUE, $5)
       RETURNING id, name, email, role`,
      [
        userId,
        data.name,
        data.email.toLowerCase(),
        data.role,
        data.passwordHash
      ]
    );

    if (data.role === "RIDER") {
      await client.query(
        `INSERT INTO riders (id, max_capacity)
         VALUES ($1, $2)`,
        [userId, data.maxCapacity]
      );
    }

    await client.query("COMMIT");

    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

export const findUserByEmail = async (
  email: string
): Promise<UserRecord | undefined> => {
  const result = await pool.query(
    `SELECT id, name, email, role, password_hash, is_active
     FROM users
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [email]
  );

  return result.rows[0];
};
