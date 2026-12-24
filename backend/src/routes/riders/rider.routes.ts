import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import {
  updateRiderLocationController,
  updateRiderAvailabilityController,
  updateRiderCapacityController
} from "../../controllers/riders/rider.controller";
import { acceptOfferController } from "../../controllers/riders/offer.controller";
import { getRiderOffersController } from "../../controllers/riders/rider-offer.controller";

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

router.post(
  "/offers/:offerId/accept",
  authenticate,
  authorize("RIDER"),
  acceptOfferController
);

router.get(
  "/offers",
  authenticate,
  authorize("RIDER"),
  getRiderOffersController
);

export default router;
