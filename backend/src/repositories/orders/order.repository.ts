import pool from "../../config/database";
import { CreateOrderInput } from "../../types/orders/order.types";

interface OrderResponse {
  success: boolean;
  message: string;
  id: string;
  status: string;
  paymentStatus: string;
  totalAmount: number | null;
  data: {
    id: string;
    status: string;
    paymentStatus: string;
    paymentRequired: boolean;
    requiredCapacity: number;
    totalAmount: number | null;
    deliveryLatitude: number;
    deliveryLongitude: number;
    createdAt: string;
    items: {
      name: string;
      quantity: number;
      capacityUnits: number;
      menuItemId: string | null;
      unitPrice: number | null;
      lineTotal: number | null;
    }[];
  };
}

type CreateOrderResult =
  | { type: "CREATED"; response: OrderResponse }
  | { type: "REPLAYED"; response: OrderResponse }
  | { type: "CONFLICT" };

export class MenuItemUnavailableError extends Error {}

export const createOrderTransaction = async (
  customerId: string,
  idempotencyKey: string,
  requestHash: string,
  input: CreateOrderInput
): Promise<CreateOrderResult> => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Reserve the idempotency key.
    const reservation = await client.query(
      `INSERT INTO idempotency_keys
        (customer_id, idempotency_key, request_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (customer_id, idempotency_key) DO NOTHING
       RETURNING id`,
      [customerId, idempotencyKey, requestHash]
    );

    // This key has already been used.
    if (reservation.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM idempotency_keys
         WHERE customer_id = $1 AND idempotency_key = $2`,
        [customerId, idempotencyKey]
      );

      if (existing.rowCount === 0) {
        throw new Error("Idempotency record could not be retrieved");
      }

      const existingRecord = existing.rows[0];

      if (existingRecord.request_hash.trim() !== requestHash) {
        await client.query("ROLLBACK");
        return { type: "CONFLICT" };
      }

      if (!existingRecord.response_body) {
        throw new Error("Idempotency record has no completed response");
      }

      const response = existingRecord.response_body as OrderResponse;

      await client.query("COMMIT");

      return { type: "REPLAYED", response };
    }

    // Lock the catalogue rows until the price and capacity snapshots are saved.
    const menuIds = input.items.map(item => item.menuItemId);
    const menu = await client.query(
      `SELECT id FROM menu_items WHERE id = ANY($1::uuid[]) AND is_available
       ORDER BY id FOR SHARE`,
      [menuIds]
    );
    if (menu.rowCount !== menuIds.length) {
      throw new MenuItemUnavailableError("A selected menu item is unavailable");
    }

    // Use PostgreSQL numeric arithmetic for both capacity and INR totals.
    const capacityResult = await client.query(
      `SELECT SUM(m.capacity_units * x.quantity) AS required_capacity,
              SUM(m.price * x.quantity) AS total_amount
       FROM jsonb_to_recordset($1::jsonb) AS x("menuItemId" uuid, quantity integer)
       JOIN menu_items m ON m.id = x."menuItemId"`,
      [JSON.stringify(input.items)]
    );

    const requiredCapacity = capacityResult.rows[0].required_capacity;
    const totalAmount = capacityResult.rows[0].total_amount;

    // New orders use pay-later; payment status remains pending until payment is collected.
    const orderResult = await client.query(
      `INSERT INTO orders (
         customer_id,
         status,
         payment_status,
         payment_required,
         required_capacity,
         total_amount,
         delivery_latitude,
         delivery_longitude
       )
       VALUES ($1, 'CREATED', 'PENDING', FALSE, $2, $3, $4, $5)
       RETURNING id, status, payment_status, payment_required, required_capacity,
                 delivery_latitude, delivery_longitude, created_at`,
      [
        customerId,
        requiredCapacity,
        totalAmount,
        input.deliveryLatitude,
        input.deliveryLongitude
      ]
    );

    const order = orderResult.rows[0];

    const pricedItems: OrderResponse["data"]["items"] = [];
    for (const item of input.items) {
      const inserted = await client.query(
        `INSERT INTO order_items
          (order_id, menu_item_id, name, quantity, capacity_units, unit_price, line_total)
         SELECT $1, id, name, $3::integer, capacity_units, price, price * $3::integer
         FROM menu_items WHERE id = $2
         RETURNING menu_item_id, name, quantity, capacity_units, unit_price, line_total`,
        [order.id, item.menuItemId, item.quantity]
      );
      const row = inserted.rows[0];
      pricedItems.push({
        menuItemId: row.menu_item_id, name: row.name, quantity: row.quantity,
        capacityUnits: Number(row.capacity_units), unitPrice: Number(row.unit_price),
        lineTotal: Number(row.line_total)
      });
    }

    await client.query(
      `INSERT INTO dispatch_outbox (order_id, event_type, payload)
       VALUES ($1, 'ORDER_CREATED', $2::jsonb)
       ON CONFLICT (order_id) WHERE event_type = 'ORDER_CREATED' DO NOTHING`,
      [order.id, JSON.stringify({ orderId: order.id })]
    );

    const response: OrderResponse = {
      success: true,
      message: "Order created successfully",
      id: order.id,
      status: order.status,
      paymentStatus: order.payment_status,
      totalAmount: Number(totalAmount),
      data: {
        id: order.id,
        status: order.status,
        paymentStatus: order.payment_status,
        paymentRequired: order.payment_required,
        requiredCapacity: Number(order.required_capacity),
        totalAmount: Number(totalAmount),
        deliveryLatitude: Number(order.delivery_latitude),
        deliveryLongitude: Number(order.delivery_longitude),
        createdAt: order.created_at.toISOString(),
        items: pricedItems
      }
    };

    // Complete the idempotency record.
    await client.query(
      `UPDATE idempotency_keys
       SET order_id = $1, response_body = $2
       WHERE customer_id = $3 AND idempotency_key = $4`,
      [order.id, JSON.stringify(response), customerId, idempotencyKey]
    );

    // Commit order, items, dispatch event, and idempotency record together.
    await client.query("COMMIT");

    return { type: "CREATED", response };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

// Fetch an order by ID for a specific customer.
export const getOrderById = async (
  orderId: string,
  customerId: string
) => {
  const orderResult = await pool.query(
    `SELECT
       id,
       status,
       payment_status,
       payment_required,
       paid_at,
       required_capacity,
       total_amount,
       delivery_latitude,
       delivery_longitude,
       created_at
     FROM orders
     WHERE id = $1 AND customer_id = $2`,
    [orderId, customerId]
  );

  if (orderResult.rowCount === 0) {
    return null;
  }

  const order = orderResult.rows[0];

  const itemsResult = await pool.query(
    `SELECT name, quantity, capacity_units, menu_item_id, unit_price, line_total
     FROM order_items
     WHERE order_id = $1
     ORDER BY created_at ASC, id ASC`,
    [orderId]
  );

  return {
    id: order.id,
    status: order.status,
    paymentStatus: order.payment_status,
    paymentRequired: order.payment_required,
    paidAt: order.paid_at ? order.paid_at.toISOString() : null,
    requiredCapacity: Number(order.required_capacity),
    totalAmount: order.total_amount === null ? null : Number(order.total_amount),
    deliveryLatitude: Number(order.delivery_latitude),
    deliveryLongitude: Number(order.delivery_longitude),
    createdAt: order.created_at.toISOString(),
    items: itemsResult.rows.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      capacityUnits: Number(item.capacity_units),
      menuItemId: item.menu_item_id,
      unitPrice: item.unit_price === null ? null : Number(item.unit_price),
      lineTotal: item.line_total === null ? null : Number(item.line_total)
    }))
  };
};
