
import { PoolClient } from "pg";
import pool from "../../config/database";

export type PrepareDispatchResult =
  | "PREPARED"
  | "ORDER_NOT_FOUND"
  | "SKIPPED";

export const prepareOrderForDispatch = async (
  orderId: string,
  jobId: string,
  attemptNumber: number
): Promise<PrepareDispatchResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query(
      `SELECT id, status
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId]
    );

    if (orderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "ORDER_NOT_FOUND";
    }

    const order = orderResult.rows[0];

    if (order.status !== "CREATED" &&
        order.status !== "READY_FOR_DISPATCH") {
      await client.query("ROLLBACK");
      return "SKIPPED";
    }

    if (order.status === "CREATED") {
      await client.query(
        `UPDATE orders
         SET status = 'READY_FOR_DISPATCH',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [orderId]
      );
    }

    await client.query(
      `INSERT INTO dispatch_attempts (
         order_id,
         job_id,
         attempt_number,
         status
       )
       VALUES ($1, $2, $3, 'STARTED')
       ON CONFLICT (job_id, attempt_number) DO NOTHING`,
      [orderId, jobId, attemptNumber]
    );

    await client.query("COMMIT");

    return "PREPARED";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
