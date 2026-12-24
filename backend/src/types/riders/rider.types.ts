export interface UpdateRiderLocationInput {
  latitude: number;
  longitude: number;
  recordedAt: string;
}


export interface UpdateRiderAvailabilityInput {
  status: RiderAvailabilityStatus;
}

export interface UpdateRiderCapacityInput {
  maxCapacity: number;
}