import pool from "../../config/database";
import { CreateOrderInput } from "../../types/orders/order.types";

interface OrderResponse {
  success: boolean;
  message: string;
  data: {
    id: string;
    status: string;
    requiredCapacity: number;
    deliveryLatitude: number;
    deliveryLongitude: number;
    createdAt: string;
    items: {
      name: string;
      quantity: number;
      capacityUnits: number;
    }[];
  };
}

type CreateOrderResult =
  | { type: "CREATED"; response: OrderResponse }
  | { type: "REPLAYED"; response: OrderResponse }
  | { type: "CONFLICT" };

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

    // Calculate total capacity using PostgreSQL numeric arithmetic.
    const capacityResult = await client.query(
      `SELECT SUM(
         (item->>'quantity')::integer *
         (item->>'capacityUnits')::numeric
       ) AS required_capacity
       FROM jsonb_array_elements($1::jsonb) AS item`,
      [JSON.stringify(input.items)]
    );

    const requiredCapacity = capacityResult.rows[0].required_capacity;

    // Create the order.
    const orderResult = await client.query(
      `INSERT INTO orders (
         customer_id,
         status,
         required_capacity,
         delivery_latitude,
         delivery_longitude
       )
       VALUES ($1, 'CREATED', $2, $3, $4)
       RETURNING id, status, required_capacity,
                 delivery_latitude, delivery_longitude, created_at`,
      [
        customerId,
        requiredCapacity,
        input.deliveryLatitude,
        input.deliveryLongitude
      ]
    );

    const order = orderResult.rows[0];

    // Insert all order items.
    for (const item of input.items) {
      await client.query(
        `INSERT INTO order_items
          (order_id, name, quantity, capacity_units)
         VALUES ($1, $2, $3, $4)`,
        [order.id, item.name, item.quantity, item.capacityUnits]
      );
    }

    // Save the dispatch event in the same transaction as the order.
    await client.query(
      `INSERT INTO dispatch_outbox (
         order_id,
         event_type,
         payload
       )
       VALUES ($1, 'ORDER_CREATED', $2::jsonb)`,
      [
        order.id,
        JSON.stringify({
          orderId: order.id
        })
      ]
    );

    const response: OrderResponse = {
      success: true,
      message: "Order created successfully",
      data: {
        id: order.id,
        status: order.status,
        requiredCapacity: Number(order.required_capacity),
        deliveryLatitude: Number(order.delivery_latitude),
        deliveryLongitude: Number(order.delivery_longitude),
        createdAt: order.created_at.toISOString(),
        items: input.items
      }
    };

    // Complete the idempotency record.
    await client.query(
      `UPDATE idempotency_keys
       SET order_id = $1, response_body = $2
       WHERE customer_id = $3 AND idempotency_key = $4`,
      [order.id, JSON.stringify(response), customerId, idempotencyKey]
    );

    // Commit order, items, idempotency record, and outbox event together.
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
       required_capacity,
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
    `SELECT name, quantity, capacity_units
     FROM order_items
     WHERE order_id = $1
     ORDER BY created_at ASC, id ASC`,
    [orderId]
  );

  return {
    id: order.id,
    status: order.status,
    requiredCapacity: Number(order.required_capacity),
    deliveryLatitude: Number(order.delivery_latitude),
    deliveryLongitude: Number(order.delivery_longitude),
    createdAt: order.created_at.toISOString(),
    items: itemsResult.rows.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      capacityUnits: Number(item.capacity_units)
    }))
  };
};