import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import {
  createOrderController,
  getOrderController
} from "../../controllers/orders/order.controller";

const router = Router();

router.post(
  "/",
  authenticate,
  authorize("CUSTOMER"),
  createOrderController
);
router.get("/:id", authenticate, authorize("CUSTOMER"), getOrderController);
export default router;
