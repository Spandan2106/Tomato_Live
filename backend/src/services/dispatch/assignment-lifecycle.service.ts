import {
  RiderOrderTransition,
  transitionRiderOrder
} from "../../repositories/dispatch/assignment-lifecycle.repository";

export const transitionAssignedOrder = (
  orderId: string,
  riderId: string,
  nextStatus: RiderOrderTransition
) => transitionRiderOrder(orderId, riderId, nextStatus);
