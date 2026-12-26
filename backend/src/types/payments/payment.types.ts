export type PaymentStatus = "PENDING" | "PAID" | "FAILED";

export type PaymentWebhookEventType = "payment.succeeded" | "payment.failed";

export interface PaymentWebhookEvent {
  id: string;
  type: PaymentWebhookEventType;
  orderId: string;
  amount: number;
  normalizedAmount: string;
}

export interface PaymentWebhookResponse {
  success: boolean;
  message: string;
  duplicate?: boolean;
  data?: {
    eventId: string;
    orderId: string;
    orderStatus: string;
    paymentStatus: PaymentStatus;
    amount: number;
  };
}
