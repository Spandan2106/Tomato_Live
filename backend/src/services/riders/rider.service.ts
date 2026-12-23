
export const updateRiderLocation = async (
  riderId: string,
  input: UpdateRiderLocationInput
) => {
  return saveRiderLocation(riderId, input);
};
