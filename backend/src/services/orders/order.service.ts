import { createHash } from "crypto";
import { CreateOrderInput } from "../../types/orders/order.types";
import { createOrderTransaction } from "../../repositories/orders/order.repository";
import { getOrderById } from "../../repositories/orders/order.repository";

export class InvalidIdempotencyKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidIdempotencyKeyError";
  }
}

export const createOrder = async (
  customerId: string,
  idempotencyKey: string,
  input: CreateOrderInput
) => {
  const normalizedKey = idempotencyKey.trim();

  if (!normalizedKey || normalizedKey.length > 255) {
    throw new InvalidIdempotencyKeyError(
      "A valid Idempotency-Key header is required (maximum 255 characters)"
    );
  }

  // Generate a stable SHA-256 hash of the validated request.
  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");

  return createOrderTransaction(
    customerId,
    normalizedKey,
    requestHash,
    input
  );
};

// Retrieves an order by its ID and the associated customer ID.
export const getOrder = async (
  orderId: string,
  customerId: string
) => {
  return getOrderById(orderId, customerId);
};
