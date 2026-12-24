export interface UpdateRiderLocationInput {
  latitude: number;
  longitude: number;
  recordedAt: string;
}

export type RiderAvailabilityStatus = "AVAILABLE" | "OFFLINE";

export interface UpdateRiderAvailabilityInput {
  status: RiderAvailabilityStatus;
}

export interface UpdateRiderCapacityInput {
  maxCapacity: number;
}