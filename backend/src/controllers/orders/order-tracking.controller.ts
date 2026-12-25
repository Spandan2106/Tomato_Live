import { Request, Response } from "express";
import { getTrackingOrders } from "../../repositories/orders/order-tracking.repository";
import {
  buildTrackingSnapshot,
  orderTrackingStreamManager
} from "../../services/orders/order-tracking.service";

const notFound = (res: Response): void => {
  res.status(404).json({
    success: false,
    message: "Order not found"
  });
};

export const trackOrderController = async (
  req: Request,
  res: Response
): Promise<void> => {
  const customerId = req.user?.id;
  const orderId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  if (!customerId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(orderId)) {
    notFound(res);
    return;
  }

  try {
    const rows = await getTrackingOrders([{ orderId, customerId }]);
    if (rows.length === 0) {
      notFound(res);
      return;
    }

    if (!orderTrackingStreamManager.canSubscribe(customerId)) {
      res.status(429).json({
        success: false,
        message: "Too many active tracking streams"
      });
      return;
    }

    const snapshot = buildTrackingSnapshot(rows[0]);
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.flushHeaders();

    if (!orderTrackingStreamManager.subscribe(customerId, snapshot, res)) {
      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    }
  } catch (error) {
    console.error("Order tracking request failed:", error);
    if (res.headersSent) {
      res.end();
      return;
    }

    res.status(500).json({
      success: false,
      message: "Failed to start order tracking"
    });
  }
};
