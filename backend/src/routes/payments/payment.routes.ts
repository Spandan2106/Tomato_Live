import express, { Router } from "express";
import { handlePaymentWebhookController } from "../../controllers/payments/payment-webhook.controller";

const router = Router();

// Parse raw bytes here so HMAC verification hashes the exact wire payload.
router.post(
  "/webhook",
  express.raw({
    type: ["application/json", "application/*+json"],
    limit: "100kb"
  }),
  handlePaymentWebhookController
);

export default router;
