import { Request, Response } from "express";
import { processPaymentWebhook } from "../../services/payments/payment-webhook.service";
import {
  getPaymentWebhookSecret,
  getPaymentWebhookToleranceSeconds,
  verifyPaymentWebhookSignature
} from "../../utils/payment-webhook-signature";
import {
  parseRawJsonBody,
  validatePaymentWebhookPayload
} from "../../validators/payment-webhook.validator";

export const handlePaymentWebhookController = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const secret = getPaymentWebhookSecret();
    if (!secret) {
      return res.status(503).json({
        success: false,
        message: "Payment webhook is not configured"
      });
    }

    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Expected raw JSON request body"
      });
    }

    const toleranceSeconds = getPaymentWebhookToleranceSeconds();
    const signatureResult = verifyPaymentWebhookSignature({
      header: req.get("X-Signature"),
      rawBody: req.body,
      secret,
      toleranceSeconds
    });

    if (!signatureResult.valid) {
      return res.status(401).json({
        success: false,
        message: signatureResult.message
      });
    }

    const parsedJson = parseRawJsonBody(req.body);
    if (!parsedJson.success) {
      return res.status(400).json({
        success: false,
        message: parsedJson.message
      });
    }

    const validation = validatePaymentWebhookPayload(parsedJson.data);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: validation.message
      });
    }

    const result = await processPaymentWebhook(validation.data);

    switch (result.type) {
      case "PROCESSED":
      case "DUPLICATE":
        return res.status(200).json(result.response);
      case "EVENT_CONFLICT":
        return res.status(409).json({
          success: false,
          message: "Webhook event ID already used with a different payload"
        });
      case "ORDER_NOT_FOUND":
        return res.status(404).json({
          success: false,
          message: "Order not found"
        });
      case "ORDER_AMOUNT_MISSING":
        return res.status(409).json({
          success: false,
          message: "Order has no payable amount recorded"
        });
      case "AMOUNT_MISMATCH":
        return res.status(409).json({
          success: false,
          message: "Payment amount does not match order total"
        });
      case "ORDER_CANCELLED":
        return res.status(409).json({
          success: false,
          message: "Cancelled order cannot accept payment"
        });
      case "ORDER_ALREADY_PAID":
        return res.status(409).json({
          success: false,
          message: "Order has already been paid"
        });
      case "INVALID_ORDER_STATE":
        return res.status(409).json({
          success: false,
          message: "Order is not in a payable state"
        });
    }
  } catch (error) {
    console.error("Payment webhook error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to process payment webhook"
    });
  }
};
