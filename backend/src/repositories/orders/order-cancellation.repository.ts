import { PoolClient } from "pg";
import pool from "../../config/database";
import { isValidStatusTransition } from "../../validators/order-status.validator";
import { OrderStatus } from "../../types/orders/order-status.types";

export type CancelOrderResult =
  | "CANCELLED"
  | "ORDER_NOT_FOUND"
  | "INVALID_ORDER_STATE"
  | "ALREADY_CANCELLED";

export const cancelCustomerOrder = async (
  orderId: string,
  customerId: string
): Promise<CancelOrderResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query<{
      id: string;
      status: OrderStatus;
    }>(
      `SELECT id, status
       FROM orders
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [orderId, customerId]
    );

    if (orderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return "ORDER_NOT_FOUND";
    }

    const order = orderResult.rows[0];
    if (order.status === "CANCELLED") {
      await client.query("ROLLBACK");
      return "ALREADY_CANCELLED";
    }

    if (!isValidStatusTransition(order.status, "CANCELLED")) {
      await client.query("ROLLBACK");
      return "INVALID_ORDER_STATE";
    }

    const assignmentResult = await client.query(
      `SELECT id, rider_id, status, assigned_capacity
       FROM assignments
       WHERE order_id = $1 AND status = 'ACTIVE'
       FOR UPDATE`,
      [orderId]
    );
    const assignment = assignmentResult.rows[0];

    if (order.status === "ASSIGNED" && !assignment) {
      throw new Error("Assigned order has no active assignment");
    }
    if (order.status !== "ASSIGNED" && assignment) {
      throw new Error("Unassigned order has an active assignment");
    }

    if (assignment) {
      const riderResult = await client.query(
        `SELECT current_load
         FROM riders
         WHERE id = $1
         FOR UPDATE`,
        [assignment.rider_id]
      );

      if (riderResult.rowCount === 0) {
        throw new Error("Assigned rider profile is missing");
      }

      const assignedCapacity = Number(assignment.assigned_capacity);
      const currentLoad = Number(riderResult.rows[0].current_load);
      if (currentLoad < assignedCapacity) {
        throw new Error("Rider load is lower than the active assignment capacity");
      }

      const cancelledAssignment = await client.query(
        `UPDATE assignments
         SET status = 'CANCELLED',
             ended_at = clock_timestamp(),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'ACTIVE'
         RETURNING id`,
        [assignment.id]
      );

      if (cancelledAssignment.rowCount !== 1) {
        throw new Error("Active assignment changed during order cancellation");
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
        [assignedCapacity, assignment.rider_id]
      );
    }

    await client.query(
      `UPDATE dispatch_offers
       SET status = 'CANCELLED', responded_at = CURRENT_TIMESTAMP
       WHERE order_id = $1 AND status = 'PENDING'`,
      [orderId]
    );

    await client.query(
      `UPDATE dispatch_attempts
       SET status = 'FAILED',
           reason = 'Order cancelled',
           completed_at = CURRENT_TIMESTAMP
       WHERE order_id = $1 AND status = 'STARTED'`,
      [orderId]
    );

    const cancelledOrder = await client.query(
      `UPDATE orders
       SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = $2`,
      [orderId, order.status]
    );

    if (cancelledOrder.rowCount !== 1) {
      throw new Error("Order state changed during cancellation");
    }

    await client.query("COMMIT");
    return "CANCELLED";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
