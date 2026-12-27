import {
  RiderOrderTransition,
  transitionRiderOrder
} from "../../repositories/dispatch/assignment-lifecycle.repository";

export const transitionAssignedOrder = (
  orderId: string,
  riderId: string,
  nextStatus: RiderOrderTransition,
  cashCollected = false
) => transitionRiderOrder(orderId, riderId, nextStatus, cashCollected);
