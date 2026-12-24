
import { findEligibleRiders } from "../../repositories/dispatch/rider-candidate.repository";
import {
  createDispatchOffers,
  markDispatchAttemptNoRider
} from "../../repositories/dispatch/dispatch-offer.repository";

export const dispatchOrder = async (
  orderId: string,
  jobId: string,
  attemptNumber: number
): Promise<{ offerCount: number }> => {
  const candidates = await findEligibleRiders(orderId, 5);

  const offers = await createDispatchOffers(
    orderId,
    candidates.map((rider) => rider.rider_id)
  );

  if (offers.length === 0) {
    await markDispatchAttemptNoRider(jobId, attemptNumber);
    console.log(`No eligible riders for order ${orderId}`);

    return { offerCount: 0 };
  }

  console.log(
    `Created ${offers.length} dispatch offers for order ${orderId}`
  );

  return { offerCount: offers.length };
};
