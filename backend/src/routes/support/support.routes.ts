import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import { askSupportController } from "../../controllers/support/support.controller";

const router = Router();

const supportAskRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many support requests"
  }
});

router.post(
  "/ask",
  authenticate,
  authorize("CUSTOMER"),
  supportAskRateLimit,
  askSupportController
);

export default router;
