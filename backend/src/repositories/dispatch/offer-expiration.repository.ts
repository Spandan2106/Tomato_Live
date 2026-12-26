import { PoolClient } from "pg";
import pool from "../../config/database";
import { scheduleRedispatch } from "./redispatch.repository";

export const expireOffersAndScheduleRedispatch = async (): Promise<number> => {
  const dueOrders = await pool.query<{ order_id: string }>(
    `
    SELECT DISTINCT order_id
    FROM dispatch_offers
    WHERE status = 'PENDING'
      AND expires_at <= CURRENT_TIMESTAMP
    ORDER BY order_id
    LIMIT 100
    `
  );

  let scheduledCount = 0;

  for (const row of dueOrders.rows) {
    const client: PoolClient = await pool.connect();

    try {
      await client.query("BEGIN");

      const orderResult = await client.query(
        `SELECT id, status, payment_status, payment_required FROM orders WHERE id = $1 FOR UPDATE`,
        [row.order_id]
      );

      if (
        orderResult.rowCount === 0 ||
        orderResult.rows[0].status !== "READY_FOR_DISPATCH" ||
        (orderResult.rows[0].payment_required && orderResult.rows[0].payment_status !== "PAID")
      ) {
        await client.query("COMMIT");
        continue;
      }

      await client.query(
        `
        UPDATE dispatch_offers
        SET status = 'EXPIRED',
            responded_at = CURRENT_TIMESTAMP
        WHERE order_id = $1
          AND status = 'PENDING'
          AND expires_at <= CURRENT_TIMESTAMP
        `,
        [row.order_id]
      );

      const pendingResult = await client.query(
        `
        SELECT 1
        FROM dispatch_offers
        WHERE order_id = $1
          AND status = 'PENDING'
          AND expires_at > CURRENT_TIMESTAMP
        LIMIT 1
        `,
        [row.order_id]
      );

      const acceptedResult = await client.query(
        `
        SELECT 1
        FROM dispatch_offers
        WHERE order_id = $1
          AND status = 'ACCEPTED'
        LIMIT 1
        `,
        [row.order_id]
      );

      if (pendingResult.rowCount === 0 && acceptedResult.rowCount === 0) {
        const roundResult = await client.query(
          `
          SELECT id
          FROM dispatch_offers
          WHERE order_id = $1
          ORDER BY created_at DESC, id DESC
          LIMIT 1
          `,
          [row.order_id]
        );

        await client.query(
          `UPDATE dispatch_attempts SET status = 'FAILED',
           reason = 'All offers expired without acceptance',
           completed_at = CURRENT_TIMESTAMP
           WHERE order_id = $1 AND status = 'STARTED'`,
          [row.order_id]
        );

        const scheduled = await scheduleRedispatch(
          client, row.order_id, `expired-${roundResult.rows[0].id}`, 0
        );
        if (scheduled) {
          scheduledCount++;
        } else {
          console.warn(`Automatic redispatch stopped for ${row.order_id}: limit reached or round already scheduled`);
        }
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return scheduledCount;
};

// Recover attempts left by older workers that committed STARTED before
// creating offers. Current dispatch transactions cannot leave that gap.
export const recoverStaleDispatchAttempts = async (): Promise<void> => {
  const stale = await pool.query<{ order_id: string }>(
    `SELECT DISTINCT order_id FROM dispatch_attempts
     WHERE status = 'STARTED' AND started_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes'
     ORDER BY order_id LIMIT 100`
  );
  for (const row of stale.rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const order = await client.query(
        "SELECT status, payment_status, payment_required FROM orders WHERE id = $1 FOR UPDATE", [row.order_id]
      );
      const pending = await client.query(
        "SELECT 1 FROM dispatch_offers WHERE order_id = $1 AND status = 'PENDING' LIMIT 1",
        [row.order_id]
      );
      if (!pending.rowCount && order.rowCount) {
        const recovered = await client.query<{ id: string }>(
          `UPDATE dispatch_attempts SET status = 'FAILED', completed_at = CURRENT_TIMESTAMP,
           reason = 'Processing interrupted before completion'
           WHERE order_id = $1 AND status = 'STARTED'
           AND started_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes' RETURNING id`,
          [row.order_id]
        );
        if (
          recovered.rowCount &&
          order.rows[0].status === "READY_FOR_DISPATCH" &&
          (!order.rows[0].payment_required || order.rows[0].payment_status === "PAID")
        ) {
          const scheduled = await scheduleRedispatch(
            client, row.order_id, `recovered-${recovered.rows[0].id}`, 0
          );
          if (!scheduled) console.warn(`Automatic redispatch stopped for ${row.order_id}: limit reached or round already scheduled`);
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
};
