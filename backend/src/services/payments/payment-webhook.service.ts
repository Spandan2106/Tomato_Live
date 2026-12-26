import { createHash } from "crypto";
import { PaymentWebhookEvent } from "../../types/payments/payment.types";
import {
  ProcessPaymentWebhookResult,
  processPaymentWebhookTransaction
} from "../../repositories/payments/payment-webhook.repository";

export const computePaymentWebhookPayloadHash = (
  event: PaymentWebhookEvent
): string => {
  return createHash("sha256")
    .update(
      JSON.stringify({
        id: event.id,
        type: event.type,
        orderId: event.orderId,
        amount: event.normalizedAmount
      })
    )
    .digest("hex");
};

export const processPaymentWebhook = async (
  event: PaymentWebhookEvent
): Promise<ProcessPaymentWebhookResult> => {
  const payloadHash = computePaymentWebhookPayloadHash(event);
  return processPaymentWebhookTransaction(event, payloadHash);
};
