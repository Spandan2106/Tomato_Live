import { Request, Response } from "express";
import { validateCreateOrder } from "../../validators/order.validator";
import {
  createOrder,
  InvalidIdempotencyKeyError
} from "../../services/orders/order.service";
import { getOrder } from "../../services/orders/order.service";
import { MenuItemUnavailableError } from "../../repositories/orders/order.repository";

export const createOrderController = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const validation = validateCreateOrder(req.body);

    if (!validation.success) {
      res.status(400).json({
        success: false,
        message: validation.message
      });
      return;
    }

    const customerId = req.user?.id;
    const idempotencyKey = req.get("Idempotency-Key");

    if (!customerId) {
      res.status(401).json({
        success: false,
        message: "Authentication required"
      });
      return;
    }

    const result = await createOrder(
      customerId,
      idempotencyKey ?? "",
      validation.data
    );

    if (result.type === "CONFLICT") {
      res.status(409).json({
        success: false,
        message: "Idempotency key already used with a different request"
      });
      return;
    }

    res.status(result.type === "CREATED" ? 201 : 200)
      .json({
        ...result.response,
        id: result.response.data.id,
        status: result.response.data.status,
        paymentStatus: result.response.data.paymentStatus,
        totalAmount: result.response.data.totalAmount
      });

  } catch (error) {
    if (error instanceof MenuItemUnavailableError) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    if (error instanceof InvalidIdempotencyKeyError) {
      res.status(400).json({
        success: false,
        message: error.message
      });
      return;
    }

    console.error("Create order error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create order"
    });
  }
};

export const getOrderController = async (
  req: Request,
  res: Response
) => {

  try {
    const customerId = req.user?.id;

    if (!customerId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const orderId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

    const order = await getOrder(orderId, customerId);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    return res.status(200).set("Cache-Control", "no-store").json({
      success: true,
      ...order,
      data: order
    });
  } catch (error) {
    console.error("Get order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve order"
    });
  }
};
