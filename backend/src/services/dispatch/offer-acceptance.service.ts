
import {
  acceptDispatchOffer as acceptDispatchOfferRepository
} from "../../repositories/dispatch/offer-acceptance.repository";

export const acceptDispatchOffer = async (
  offerId: string,
  riderId: string
) => {
  return acceptDispatchOfferRepository(offerId, riderId);
};
