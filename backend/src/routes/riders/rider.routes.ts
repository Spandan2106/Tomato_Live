import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import { updateRiderLocationController } from "../../controllers/riders/rider.controller";

const router = Router();

router.post(
  "/location",
  authenticate,
  authorize("RIDER"),
  updateRiderLocationController
);

export default router;
