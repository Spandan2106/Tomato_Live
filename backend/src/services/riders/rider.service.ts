import { UpdateRiderLocationInput } from "../../types/riders/rider.types";
import { saveRiderLocation } from "../../repositories/riders/rider.repository";
import {
  updateRiderAvailability as updateRiderAvailabilityRepository
} from "../../repositories/riders/rider.repository";

import {
  updateRiderCapacity as updateRiderCapacityRepository
} from "../../repositories/riders/rider.repository";


export const updateRiderLocation = async (
  riderId: string,
  input: UpdateRiderLocationInput
) => {
  return saveRiderLocation(riderId, input);
};

export const updateRiderAvailability = async (
  riderId: string,
  status: "AVAILABLE" | "OFFLINE"
) => {
  return updateRiderAvailabilityRepository(riderId, status);
};

export const updateRiderCapacity = async (
  riderId: string,
  maxCapacity: number
) => {
  return updateRiderCapacityRepository(riderId, maxCapacity);
};