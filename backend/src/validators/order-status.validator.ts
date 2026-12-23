
export const isValidStatusTransition = (
  currentStatus: OrderStatus,
  nextStatus: OrderStatus
): boolean => {
  return ALLOWED_ORDER_TRANSITIONS[currentStatus].includes(nextStatus);
};