export type RiderAvailabilityStatus = "AVAILABLE" | "OFFLINE";

export interface RiderLocationPayload {
  latitude: number;
  longitude: number;
  recordedAt: string;
}

export interface RiderAvailabilityPayload {
  status: RiderAvailabilityStatus;
}

export interface RiderCapacityPayload {
  maxCapacity: number;
}

/** Matches exact SQL column names returned by GET /api/riders/offers */
export interface RiderOffer {
  offer_id: string;
  order_id: string;
  expires_at: string;
  created_at: string;
  required_capacity: number | string;
  delivery_latitude: number | string;
  delivery_longitude: number | string;
}

export interface RiderOffersResponse {
  success: boolean;
  count: number;
  data: RiderOffer[];
}

export interface RiderOrderTransitionData {
  orderId: string;
  status: "PICKED_UP" | "DELIVERED";
}

export interface RiderActiveDeliveryRef {
  orderId: string;
  status: "ASSIGNED" | "PICKED_UP" | "DELIVERED";
  acceptedAt: string;
  updatedAt: string;
  requiredCapacity?: number;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
}

export interface RiderLocalSession {
  availabilityStatus: RiderAvailabilityStatus | null;
  maxCapacity: number | null;
  lastLocationSentAt: string | null;
  lastLatitude: number | null;
  lastLongitude: number | null;
  activeDeliveries: RiderActiveDeliveryRef[];
  completedDeliveries: RiderActiveDeliveryRef[];
}
