import type { SupportAskInput } from "../types/support/support.types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_SUPPORT_QUESTION_LENGTH = 1000;

export type SupportAskValidationResult =
  | { ok: true; data: SupportAskInput }
  | { ok: false; message: string };

const parseOptionalUuid = (
  value: unknown,
  fieldName: string
): { ok: true; value?: string } | { ok: false; message: string } => {
  if (value === undefined || value === null) {
    return { ok: true };
  }

  if (typeof value !== "string") {
    return { ok: false, message: `${fieldName} must be a valid UUID string` };
  }

  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return { ok: false, message: `${fieldName} must be a valid UUID` };
  }

  return { ok: true, value: trimmed.toLowerCase() };
};

export const validateSupportAskBody = (
  body: unknown
): SupportAskValidationResult => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object" };
  }

  const record = body as Record<string, unknown>;

  if (typeof record.question !== "string") {
    return { ok: false, message: "question is required and must be a string" };
  }

  const question = record.question.trim();
  if (question.length === 0) {
    return { ok: false, message: "question cannot be empty" };
  }
  if (question.length > MAX_SUPPORT_QUESTION_LENGTH) {
    return {
      ok: false,
      message: `question must be at most ${MAX_SUPPORT_QUESTION_LENGTH} characters`
    };
  }

  const camelOrderId = parseOptionalUuid(record.orderId, "orderId");
  if (!camelOrderId.ok) {
    return camelOrderId;
  }

  const snakeOrderId = parseOptionalUuid(record.order_id, "order_id");
  if (!snakeOrderId.ok) {
    return snakeOrderId;
  }

  if (
    camelOrderId.value &&
    snakeOrderId.value &&
    camelOrderId.value !== snakeOrderId.value
  ) {
    return {
      ok: false,
      message: "orderId and order_id must match when both are provided"
    };
  }

  const orderId = camelOrderId.value ?? snakeOrderId.value;
  return {
    ok: true,
    data: orderId ? { orderId, question } : { question }
  };
};
