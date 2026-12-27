import { PoolClient } from "pg";
import pool from "../../config/database";
import { OrderStatus } from "../../types/orders/order-status.types";
import {
  PaymentStatus,
  PaymentWebhookEvent,
  PaymentWebhookResponse
} from "../../types/payments/payment.types";

export type ProcessPaymentWebhookResult =
  | { type: "PROCESSED"; response: PaymentWebhookResponse }
  | { type: "DUPLICATE"; response: PaymentWebhookResponse }
  | { type: "EVENT_CONFLICT" }
  | { type: "ORDER_NOT_FOUND" }
  | { type: "ORDER_AMOUNT_MISSING" }
  | { type: "AMOUNT_MISMATCH" }
  | { type: "ORDER_CANCELLED" }
  | { type: "ORDER_ALREADY_PAID" }
  | { type: "INVALID_ORDER_STATE" };

interface ExistingWebhookEventRow {
  payload_hash: string;
  status: string;
  response_body: PaymentWebhookResponse | null;
}

interface LockedOrderRow {
  id: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_required: boolean;
  total_amount: string | null;
  amount_matches: boolean;
}

export const processPaymentWebhookTransaction = async (
  event: PaymentWebhookEvent,
  payloadHash: string
): Promise<ProcessPaymentWebhookResult> => {
  const client: PoolClient = await pool.connect();

  try {
    await client.query("BEGIN");

    // Reserve event_id first; leave order_id NULL until order existence is verified.
    const reservation = await client.query<{ event_id: string }>(
      `INSERT INTO payment_webhook_events (
         event_id,
         event_type,
         order_id,
         amount,
         payload_hash,
         status
       )
       VALUES ($1, $2, NULL, $3::numeric(14, 2), $4, 'PROCESSING')
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [event.id, event.type, event.normalizedAmount, payloadHash]
    );

    if (reservation.rowCount === 0) {
      const existingResult = await client.query<ExistingWebhookEventRow>(
        `SELECT payload_hash, status, response_body
         FROM payment_webhook_events
         WHERE event_id = $1`,
        [event.id]
      );

      if (existingResult.rowCount === 0) {
        throw new Error("Webhook event record could not be retrieved");
      }

      const existing = existingResult.rows[0];
      if (existing.payload_hash.trim() !== payloadHash) {
        await client.query("ROLLBACK");
        return { type: "EVENT_CONFLICT" };
      }

      if (existing.status !== "PROCESSED" || !existing.response_body) {
        throw new Error("Webhook event record has no completed response");
      }

      await client.query("COMMIT");
      return {
        type: "DUPLICATE",
        response: {
          ...existing.response_body,
          duplicate: true,
          message: "Webhook event already processed"
        }
      };
    }

    const orderResult = await client.query<LockedOrderRow>(
      `SELECT
         id,
         status,
         payment_status,
         payment_required,
         total_amount,
         (
           total_amount IS NOT NULL
           AND total_amount::numeric(14, 2) = $2::numeric(14, 2)
         ) AS amount_matches
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [event.orderId, event.normalizedAmount]
    );

    if (orderResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return { type: "ORDER_NOT_FOUND" };
    }

    const order = orderResult.rows[0];

    if (order.total_amount === null) {
      await client.query("ROLLBACK");
      return { type: "ORDER_AMOUNT_MISSING" };
    }

    if (!order.amount_matches) {
      await client.query("ROLLBACK");
      return { type: "AMOUNT_MISMATCH" };
    }

    if (order.status === "CANCELLED") {
      await client.query("ROLLBACK");
      return { type: "ORDER_CANCELLED" };
    }

    let response: PaymentWebhookResponse;

    if (event.type === "payment.succeeded") {
      if (order.payment_status === "PAID") {
        await client.query("ROLLBACK");
        return { type: "ORDER_ALREADY_PAID" };
      }

      if (order.payment_required && order.status !== "CREATED") {
        await client.query("ROLLBACK");
        return { type: "INVALID_ORDER_STATE" };
      }

      await client.query(
        `INSERT INTO payments (
           order_id,
           webhook_event_id,
           amount,
           currency,
           status,
           paid_at
         )
         VALUES ($1, $2, $3::numeric(14, 2), 'INR', 'SUCCEEDED', CURRENT_TIMESTAMP)`,
        [order.id, event.id, event.normalizedAmount]
      );

      const updatedOrder = await client.query<{ status: OrderStatus }>(
        `UPDATE orders
         SET payment_status = 'PAID',
             paid_at = CURRENT_TIMESTAMP,
             status = CASE
               WHEN status = 'CREATED' THEN 'READY_FOR_DISPATCH'
               ELSE status
             END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
           AND status = $2
           AND payment_status IN ('PENDING', 'FAILED')
         RETURNING status`,
        [order.id, order.status]
      );

      if (updatedOrder.rowCount !== 1) {
        throw new Error("Order state changed during payment confirmation");
      }

      await client.query(
        `INSERT INTO dispatch_outbox (
           order_id,
           event_type,
           payload
         )
         VALUES ($1, 'ORDER_CREATED', $2::jsonb)
         ON CONFLICT (order_id) WHERE event_type = 'ORDER_CREATED' DO NOTHING`,
        [order.id, JSON.stringify({ orderId: order.id })]
      );

      response = {
        success: true,
        message: updatedOrder.rows[0].status === "READY_FOR_DISPATCH"
          ? "Payment processed and order queued for dispatch"
          : "Payment processed; order status unchanged",
        duplicate: false,
        data: {
          eventId: event.id,
          orderId: order.id,
          orderStatus: updatedOrder.rows[0].status,
          paymentStatus: "PAID",
          amount: event.amount
        }
      };
    } else {
      // payment.failed must never downgrade an already-paid order.
      if (order.payment_status === "PAID") {
        response = {
          success: true,
          message: "Order already paid; payment failure event ignored",
          duplicate: false,
          data: {
            eventId: event.id,
            orderId: order.id,
            orderStatus: order.status,
            paymentStatus: "PAID",
            amount: event.amount
          }
        };
      } else {
        if (order.payment_required && order.status !== "CREATED") {
          await client.query("ROLLBACK");
          return { type: "INVALID_ORDER_STATE" };
        }

        await client.query(
          `INSERT INTO payments (
             order_id,
             webhook_event_id,
             amount,
             currency,
             status,
             paid_at
           )
           VALUES ($1, $2, $3::numeric(14, 2), 'INR', 'FAILED', NULL)`,
          [order.id, event.id, event.normalizedAmount]
        );

        const updatedOrder = await client.query(
          `UPDATE orders
           SET payment_status = 'FAILED',
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
               AND status = $2
             AND payment_status IN ('PENDING', 'FAILED')`,
            [order.id, order.status]
        );

        if (updatedOrder.rowCount !== 1) {
          throw new Error("Order state changed during payment failure update");
        }

        response = {
          success: true,
          message: "Payment failure recorded",
          duplicate: false,
          data: {
            eventId: event.id,
            orderId: order.id,
            orderStatus: order.status,
            paymentStatus: "FAILED",
            amount: event.amount
          }
        };
      }
    }

    await client.query(
      `UPDATE payment_webhook_events
       SET order_id = $2,
           status = 'PROCESSED',
           response_body = $3::jsonb,
           processed_at = CURRENT_TIMESTAMP
       WHERE event_id = $1`,
      [event.id, order.id, JSON.stringify(response)]
    );

    await client.query("COMMIT");
    return { type: "PROCESSED", response };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
