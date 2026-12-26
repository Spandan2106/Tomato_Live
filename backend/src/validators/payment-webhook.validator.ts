import {
  PaymentWebhookEvent,
  PaymentWebhookEventType
} from "../types/payments/payment.types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_EVENT_ID_LENGTH = 255;
const MAX_AMOUNT = 999_999_999_999.99;

const ALLOWED_EVENT_TYPES = new Set<PaymentWebhookEventType>([
  "payment.succeeded",
  "payment.failed"
]);

export type ParseJsonResult =
  | { success: true; data: unknown }
  | { success: false; message: string };

export type WebhookValidationResult =
  | { success: true; data: PaymentWebhookEvent }
  | { success: false; message: string };

export const parseRawJsonBody = (rawBody: unknown): ParseJsonResult => {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    return {
      success: false,
      message: "A non-empty JSON request body is required"
    };
  }

  try {
    const text = rawBody.toString("utf8");
    return { success: true, data: JSON.parse(text) as unknown };
  } catch {
    return {
      success: false,
      message: "Malformed JSON request body"
    };
  }
};

export const validatePaymentWebhookPayload = (
  body: unknown
): WebhookValidationResult => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { success: false, message: "Invalid webhook payload" };
  }

  const record = body as Record<string, unknown>;
  const { id, type, data } = record;

  if (typeof id !== "string") {
    return { success: false, message: "id must be a non-empty string" };
  }
  const normalizedId = id.trim();
  if (!normalizedId || normalizedId.length > MAX_EVENT_ID_LENGTH) {
    return {
      success: false,
      message: "id must be between 1 and 255 characters"
    };
  }

  if (
    typeof type !== "string" ||
    !ALLOWED_EVENT_TYPES.has(type as PaymentWebhookEventType)
  ) {
    return {
      success: false,
      message: "type must be payment.succeeded or payment.failed"
    };
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { success: false, message: "data must be an object" };
  }

  const dataRecord = data as Record<string, unknown>;
  const orderId = dataRecord.order_id;
  const amount = dataRecord.amount;

  if (typeof orderId !== "string" || !UUID_PATTERN.test(orderId)) {
    return { success: false, message: "data.order_id must be a valid UUID" };
  }

  if (
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > MAX_AMOUNT
  ) {
    return {
      success: false,
      message: "data.amount must be a positive finite number"
    };
  }

  const normalizedAmount = amount.toFixed(2);
  if (Number(normalizedAmount) !== amount) {
    return {
      success: false,
      message: "data.amount must have at most 2 decimal places"
    };
  }

  return {
    success: true,
    data: {
      id: normalizedId,
      type: type as PaymentWebhookEventType,
      orderId: orderId.toLowerCase(),
      amount: Number(normalizedAmount),
      normalizedAmount
    }
  };
};
