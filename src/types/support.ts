import type { OrderStatus, TrackingSnapshot } from "./orders";

export type SupportDelayReasonCode =
  | "NONE"
  | "ORDER_CANCELLED"
  | "PAYMENT_PENDING"
  | "PAYMENT_FAILED"
  | "DISPATCH_FAILURE"
  | "NO_ELIGIBLE_RIDER"
  | "AWAITING_RIDER_ACCEPTANCE"
  | "OFFER_EXPIRED_REDISPATCHING"
  | "RIDER_LOCATION_UNAVAILABLE"
  | "RIDER_LOCATION_STALE"
  | "EXTENDED_PICKUP_WAIT"
  | "EXTENDED_DELIVERY_WAIT"
  | "DISPATCH_PENDING"
  | "UNKNOWN";

export interface SupportDelayReason {
  code: SupportDelayReasonCode;
  isDelayed: boolean;
  summary: string;
  evidence: string[];
}

export interface AskSupportRequest {
  orderId?: string;
  question: string;
}

export interface AskSupportResponseData {
  orderId: string;
  answer: string;
  status: OrderStatus;
  paymentStatus: string;
  delayReason: SupportDelayReason;
  tracking: TrackingSnapshot;
  unavailableFields: string[];
  model: string;
}
