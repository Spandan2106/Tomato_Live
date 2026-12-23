import { UpdateRiderLocationInput } from "../../types/riders/rider.types";
import { saveRiderLocation } from "../../repositories/riders/rider.repository";

export const updateRiderLocation = async (
  riderId: string,
  input: UpdateRiderLocationInput
) => {
  return saveRiderLocation(riderId, input);
};
