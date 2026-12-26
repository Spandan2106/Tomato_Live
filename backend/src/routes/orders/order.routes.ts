import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import {
  createOrderController,
  getOrderController
} from "../../controllers/orders/order.controller";
import { trackOrderController } from "../../controllers/orders/order-tracking.controller";
import { cancelOrderController } from "../../controllers/orders/order-cancellation.controller";
import {
  updateAssignedOrderStatusController
} from "../../controllers/riders/assignment.controller";

const router = Router();

router.post(
  "/",
  authenticate,
  authorize("CUSTOMER"),
  createOrderController
);
router.post(
  "/:id/cancel",
  authenticate,
  authorize("CUSTOMER"),
  cancelOrderController
);
router.post(
  "/:id/status",
  authenticate,
  authorize("RIDER"),
  updateAssignedOrderStatusController
);
router.get(
  "/:id/track",
  authenticate,
  authorize("CUSTOMER"),
  trackOrderController
);
router.get("/:id", authenticate, authorize("CUSTOMER"), getOrderController);
export default router;
