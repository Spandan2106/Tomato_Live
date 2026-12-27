import { PoolClient } from "pg";
import pool from "../../config/database";
import { isValidStatusTransition } from "../../validators/order-status.validator";
import { OrderStatus } from "../../types/orders/order-status.types";

export type AssignmentLifecycleResult =
  | "UPDATED"
  | "ORDER_NOT_FOUND"
  | "ASSIGNMENT_NOT_FOUND"
  | "INVALID_ORDER_STATE"
  | "ASSIGNMENT_NOT_ACTIVE"
  | "ALREADY_COMPLETED";

export type RiderOrderTransition = "PICKED_UP" | "DELIVERED";

export const transitionRiderOrder = async (
  orderId: string,
  riderId: string,
  nextStatus: RiderOrderTransition,
  cashCollected = false
): Promise<AssignmentLifecycleResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query<{ id: string; status: OrderStatus }>(
      "SELECT id, status FROM orders WHERE id = $1 FOR UPDATE",
      [orderId]
    );

    if (orderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "ORDER_NOT_FOUND";
    }

    const assignmentResult = await client.query(
      `SELECT id, status, assigned_capacity
       FROM assignments
       WHERE order_id = $1 AND rider_id = $2
       ORDER BY assigned_at DESC
       LIMIT 1
       FOR UPDATE`,
      [orderId, riderId]
    );

    if (assignmentResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "ASSIGNMENT_NOT_FOUND";
    }

    const order = orderResult.rows[0];
    const assignment = assignmentResult.rows[0];

    if (
      nextStatus === "DELIVERED" &&
      assignment.status === "COMPLETED" &&
      order.status === "DELIVERED"
    ) {
      await client.query("ROLLBACK");
      return "ALREADY_COMPLETED";
    }

    if (assignment.status !== "ACTIVE") {
      await client.query("ROLLBACK");
      return "ASSIGNMENT_NOT_ACTIVE";
    }

    if (!isValidStatusTransition(order.status, nextStatus)) {
      await client.query("ROLLBACK");
      return "INVALID_ORDER_STATE";
    }

    if (nextStatus === "PICKED_UP") {
      await client.query(
        `UPDATE orders
         SET status = 'PICKED_UP', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'ASSIGNED'`,
        [orderId]
      );
      await client.query("COMMIT");
      return "UPDATED";
    }

    const riderResult = await client.query(
      `SELECT current_load
       FROM riders
       WHERE id = $1
       FOR UPDATE`,
      [riderId]
    );

    if (riderResult.rowCount === 0) {
      throw new Error("Assigned rider profile is missing");
    }

    const assignedCapacity = Number(assignment.assigned_capacity);
    const currentLoad = Number(riderResult.rows[0].current_load);
    if (currentLoad < assignedCapacity) {
      throw new Error("Rider load is lower than the active assignment capacity");
    }

    const completed = await client.query(
      `UPDATE assignments
       SET status = 'COMPLETED',
           ended_at = clock_timestamp(),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'ACTIVE'
       RETURNING id`,
      [assignment.id]
    );

    if (completed.rowCount !== 1) {
      throw new Error("Active assignment changed during completion");
    }

    await client.query(
      `UPDATE riders
       SET current_load = current_load - $1,
           availability_status = CASE
             WHEN availability_status = 'BUSY'
              AND current_load - $1 < max_capacity THEN 'AVAILABLE'
             ELSE availability_status
           END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [assignedCapacity, riderId]
    );

    const delivered = await client.query(
      `UPDATE orders
       SET status = 'DELIVERED',
           payment_status = CASE
             WHEN $2::boolean AND NOT payment_required THEN 'PAID'
             ELSE payment_status
           END,
           paid_at = CASE
             WHEN $2::boolean AND NOT payment_required
               THEN COALESCE(paid_at, clock_timestamp())
             ELSE paid_at
           END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'PICKED_UP'`,
      [orderId, cashCollected]
    );

    if (delivered.rowCount !== 1) {
      throw new Error("Order state changed during assignment completion");
    }

    await client.query("COMMIT");
    return "UPDATED";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
