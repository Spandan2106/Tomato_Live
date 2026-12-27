import { Request, Response } from "express";
import { transitionAssignedOrder } from "../../services/dispatch/assignment-lifecycle.service";
import { RiderOrderTransition } from "../../repositories/dispatch/assignment-lifecycle.repository";

const orderIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const transitionOrder = async (
  req: Request,
  res: Response,
  nextStatus: RiderOrderTransition,
  orderId: unknown = req.params.orderId
) => {
  try {
    const riderId = req.user?.id;

    if (!riderId) {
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

    const cashCollected = req.body?.cashCollected;
    if (
      (cashCollected !== undefined && typeof cashCollected !== "boolean") ||
      (nextStatus === "DELIVERED" && cashCollected === undefined) ||
      (nextStatus !== "DELIVERED" && cashCollected === true)
    ) {
      return res.status(400).json({
        success: false,
        message: "Delivery requires an explicit boolean cash-collection confirmation"
      });
    }

    const result = await transitionAssignedOrder(
      orderId,
      riderId,
      nextStatus,
      cashCollected === true
    );
    const responses: Record<string, { status: number; message: string }> = {
      UPDATED: {
        status: 200,
        message: nextStatus === "PICKED_UP"
          ? "Order marked as picked up"
          : "Order completed and rider capacity released"
      },
      ORDER_NOT_FOUND: {
        status: 404,
        message: "Assigned order not found"
      },
      ASSIGNMENT_NOT_FOUND: {
        status: 404,
        message: "Assigned order not found"
      },
      INVALID_ORDER_STATE: {
        status: 409,
        message: "Order is not in a valid state for this action"
      },
      ASSIGNMENT_NOT_ACTIVE: {
        status: 409,
        message: "Assignment is not active"
      },
      ALREADY_COMPLETED: {
        status: 409,
        message: "Assignment has already been completed"
      }
    };
    const response = responses[result];

    return res.status(response.status).json({
      success: result === "UPDATED",
      message: response.message,
      ...(result === "UPDATED"
        ? { data: { orderId, status: nextStatus } }
        : {})
    });
  } catch (error) {
    console.error("Rider order transition error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update assigned order"
    });
  }
};

export const markOrderPickedUpController = (req: Request, res: Response) =>
  transitionOrder(req, res, "PICKED_UP");

export const completeAssignedOrderController = (req: Request, res: Response) =>
  transitionOrder(req, res, "DELIVERED");

export const updateAssignedOrderStatusController = (
  req: Request,
  res: Response
) => {
  const status = req.body?.status;
  if (status !== "PICKED_UP" && status !== "DELIVERED") {
    return res.status(400).json({
      success: false,
      message: "status must be PICKED_UP or DELIVERED"
    });
  }
  return transitionOrder(req, res, status, req.params.id);
};
