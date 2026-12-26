import type { TrackingSnapshot } from "../../services/orders/order-tracking.service";

export type DelayReasonCode =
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

export type RiderLocationFreshness =
  | "FRESH"
  | "STALE"
  | "MISSING"
  | "NOT_ASSIGNED";

export interface DelayAssessment {
  code: DelayReasonCode;
  isDelayed: boolean;
  summary: string;
  evidence: string[];
}

export interface SupportOrderItemFact {
  name: string;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
}

export interface SupportAssignmentFact {
  id: string;
  status: string;
  assignedAt: string;
  endedAt: string | null;
  riderId: string;
  riderName: string | null;
  riderAvailabilityStatus: string | null;
  riderLocationFreshness: RiderLocationFreshness;
  lastLocationAt: string | null;
  locationAgeSeconds: number | null;
}

export interface SupportDispatchFact {
  totalAttempts: number;
  latestAttemptStatus: string | null;
  latestAttemptReason: string | null;
  latestAttemptAt: string | null;
  pendingOffers: number;
  expiredOffers: number;
  declinedOffers: number;
  acceptedOffers: number;
  outboxStatus: string | null;
  outboxAttempts: number;
  outboxHasError: boolean;
}

export interface SupportOrderFacts {
  evaluatedAt: string;
  order: {
    id: string;
    status: string;
    paymentStatus: string;
    paymentRequired: boolean;
    paidAt: string | null;
    totalAmount: number | null;
    createdAt: string;
    updatedAt: string;
    deliveryLatitude: number;
    deliveryLongitude: number;
    items: SupportOrderItemFact[];
  };
  assignment: SupportAssignmentFact | null;
  tracking: TrackingSnapshot;
  dispatch: SupportDispatchFact;
  delay: DelayAssessment;
  unavailableFields: string[];
}

export interface SupportAskInput {
  orderId?: string;
  question: string;
}

export interface SupportAskResponseData {
  orderId: string;
  answer: string;
  status: string;
  paymentStatus: string;
  delayReason: DelayAssessment;
  tracking: TrackingSnapshot;
  unavailableFields: string[];
  model: string;
}
