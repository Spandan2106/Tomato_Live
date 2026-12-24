import { getPendingRiderOffers } from "../../repositories/dispatch/rider-offer.repository";

export const getRiderPendingOffers = async (riderId: string) => {
  return getPendingRiderOffers(riderId);
};