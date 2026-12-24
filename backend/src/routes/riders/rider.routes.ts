import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import {
  updateRiderLocationController,
  updateRiderAvailabilityController,
  updateRiderCapacityController
} from "../../controllers/riders/rider.controller";

const router = Router();

router.post(
  "/location",
  authenticate,
  authorize("RIDER"),
  updateRiderLocationController
);

router.patch(
  "/availability",
  authenticate,
  authorize("RIDER"),
  updateRiderAvailabilityController
);

router.patch(
  "/capacity",
  authenticate,
  authorize("RIDER"),
  updateRiderCapacityController
);

export default router;
