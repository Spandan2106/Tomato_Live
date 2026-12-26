import "dotenv/config";
import { stdin, stdout } from "process";
import { createInterface } from "readline/promises";
import pool from "../config/database";
import { hashPassword } from "../utils/password.utils";
import {
  parseProvisioningAction,
  validateProvisioningRiderCapacity,
  provisioningRoleForAction
} from "./provisioning-validation";

const askHidden = async (prompt: string): Promise<string> => {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Provisioning requires an interactive terminal for password input");
  }

  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();

  let value = "";
  let complete: ((value: string) => void) | undefined;
  let fail: ((error: Error) => void) | undefined;
  const result = new Promise<string>((resolve, reject) => {
    complete = resolve;
    fail = reject;
  });
  const onData = (chunk: Buffer): void => {
    for (const character of chunk.toString("utf8")) {
      if (character === "\u0003") {
        fail?.(new Error("Provisioning cancelled"));
        return;
      }
      if (character === "\r" || character === "\n") {
        complete?.(value);
        return;
      }
      if (character === "\u007f" || character === "\b") {
        value = value.slice(0, -1);
        continue;
      }
      value += character;
    }
  };

  stdin.on("data", onData);
  try {
    return await result;
  } finally {
    stdin.removeListener("data", onData);
    stdin.setRawMode(false);
    stdout.write("\n");
  }
};

const run = async (): Promise<void> => {
  const prompts = createInterface({ input: stdin, output: stdout });
  let password = "";
  let confirmation = "";

  try {
    const email = (await prompts.question("Email: ")).trim().toLowerCase();
    const actionInput = (await prompts.question(
      "Action (CREATE_RIDER, CREATE_ADMIN, APPROVE_RIDER or RESET_RIDER_PASSWORD): "
    ))
      .trim();
    const role = parseProvisioningAction(actionInput);
    const name = role === "APPROVE_RIDER" || role === "RESET_RIDER_PASSWORD"
      ? undefined
      : (await prompts.question("Name: ")).trim();
    const capacityInput = role === "CREATE_RIDER"
      ? await prompts.question("Maximum capacity: ")
      : undefined;
    prompts.close();

    if (name !== undefined && (!name || name.length > 120)) {
      throw new Error("Name must contain 1 to 120 characters");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
      throw new Error("A valid email address is required");
    }
    if (role === null) {
      throw new Error(
        "Choose CREATE_RIDER, CREATE_ADMIN, APPROVE_RIDER or RESET_RIDER_PASSWORD"
      );
    }

    let maxCapacity: number | undefined;
    if (role === "CREATE_RIDER" && capacityInput !== undefined) {
      maxCapacity = validateProvisioningRiderCapacity(capacityInput) ?? undefined;
      if (maxCapacity === undefined) {
        throw new Error(
          "Maximum capacity must be a positive integer no greater than 999999999"
        );
      }
    }

    if (role === "APPROVE_RIDER") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const existing = await client.query<{
          id: string;
          is_active: boolean;
        }>(
          `SELECT users.id, users.is_active
           FROM users
           INNER JOIN riders ON riders.id = users.id
           WHERE LOWER(users.email) = $1 AND users.role = 'RIDER'
           FOR UPDATE OF users, riders`,
          [email]
        );
        if (!existing.rowCount || !existing.rows[0].is_active) {
          throw new Error("No active rider account exists for that email");
        }
        await client.query(
          "UPDATE riders SET approved = TRUE WHERE id = $1",
          [existing.rows[0].id]
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      console.log(`Approved rider account ${email}.`);
      return;
    }

    password = await askHidden("Password (input hidden): ");
    confirmation = await askHidden("Confirm password (input hidden): ");
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      throw new Error("Password must contain at least 8 characters and no more than 72 UTF-8 bytes");
    }
    if (password !== confirmation) {
      throw new Error("Passwords do not match");
    }

    const passwordHash = await hashPassword(password);
    password = "";
    confirmation = "";

    if (role === "RESET_RIDER_PASSWORD") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const existing = await client.query<{ id: string }>(
          `SELECT users.id
           FROM users
           INNER JOIN riders ON riders.id = users.id
           WHERE LOWER(users.email) = $1
             AND users.role = 'RIDER'
             AND users.is_active = TRUE
           FOR UPDATE OF users, riders`,
          [email]
        );
        if (!existing.rowCount) {
          throw new Error("No active rider account exists for that email");
        }
        await client.query(
          "UPDATE users SET password_hash = $1 WHERE id = $2",
          [passwordHash, existing.rows[0].id]
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      console.log(`Reset password for existing rider account ${email}.`);
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (name, email, role, is_active, password_hash)
         VALUES ($1, $2, $3, TRUE, $4)
         RETURNING id`,
        [
          name,
          email,
          provisioningRoleForAction(role),
          passwordHash
        ]
      );

      if (role === "CREATE_RIDER") {
        await client.query(
          `INSERT INTO riders (id, max_capacity, approved)
           VALUES ($1, $2, TRUE)`,
          [user.rows[0].id, maxCapacity]
        );
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new Error("An account with this email already exists");
      }
      throw error;
    } finally {
      client.release();
    }

    console.log(
      `Provisioned ${role === "CREATE_RIDER" ? "RIDER" : "ADMIN"} account ${email}.`
    );
  } finally {
    password = "";
    confirmation = "";
    prompts.close();
    await pool.end();
  }
};

run().catch((error: unknown) => {
  console.error(
    "Account provisioning failed:",
    error instanceof Error ? error.message : "Unknown error"
  );
  process.exitCode = 1;
});
