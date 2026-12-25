import { Request, Response } from "express";
import { cancelOrder } from "../../services/orders/order-cancellation.service";

const orderIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const cancelOrderController = async (
  req: Request,
  res: Response
) => {
  try {
    const customerId = req.user?.id;
    const { id: orderId } = req.params;

    if (!customerId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    if (typeof orderId !== "string" || !orderIdPattern.test(orderId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID"
      });
    }

    const result = await cancelOrder(orderId, customerId);
    const responses = {
      CANCELLED: {
        status: 200,
        message: "Order cancelled successfully"
      },
      ORDER_NOT_FOUND: {
        status: 404,
        message: "Order not found"
      },
      INVALID_ORDER_STATE: {
        status: 409,
        message: "Order cannot be cancelled in its current state"
      },
      ALREADY_CANCELLED: {
        status: 409,
        message: "Order has already been cancelled"
      }
    } as const;
    const response = responses[result];

    return res.status(response.status).json({
      success: result === "CANCELLED",
      message: response.message,
      ...(result === "CANCELLED"
        ? { data: { orderId, status: "CANCELLED" } }
        : {})
    });
  } catch (error) {
    console.error("Order cancellation error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to cancel order"
    });
  }
};
