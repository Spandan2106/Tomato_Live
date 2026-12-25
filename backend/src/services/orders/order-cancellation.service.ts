import { cancelCustomerOrder } from "../../repositories/orders/order-cancellation.repository";

export const cancelOrder = (orderId: string, customerId: string) =>
  cancelCustomerOrder(orderId, customerId);
