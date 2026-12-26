import { NextFunction, Request, Response, Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import {
  updateRiderLocationController,
  updateRiderAvailabilityController,
  updateRiderCapacityController
} from "../../controllers/riders/rider.controller";
import { acceptOfferController } from "../../controllers/riders/offer.controller";
import { getRiderOffersController } from "../../controllers/riders/rider-offer.controller";
import {
  completeAssignedOrderController,
  markOrderPickedUpController
} from "../../controllers/riders/assignment.controller";

const router = Router();

const requireOwnRiderPath = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const riderId = req.params.id;
  if (
    typeof riderId !== "string" ||
    riderId.toLowerCase() !== req.user?.id.toLowerCase()
  ) {
    return res.status(403).json({
      success: false,
      message: "Rider ID does not match the authenticated account"
    });
  }
  return next();
};

router.post(
  "/location",
  authenticate,
  authorize("RIDER"),
  updateRiderLocationController
);

router.post(
  "/:id/location",
  authenticate,
  authorize("RIDER"),
  requireOwnRiderPath,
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

router.post(
  "/:id/offers/:offerId/accept",
  authenticate,
  authorize("RIDER"),
  requireOwnRiderPath,
  acceptOfferController
);

router.get(
  "/offers",
  authenticate,
  authorize("RIDER"),
  getRiderOffersController
);

router.get(
  "/:id/offers",
  authenticate,
  authorize("RIDER"),
  requireOwnRiderPath,
  getRiderOffersController
);

router.post(
  "/orders/:orderId/pickup",
  authenticate,
  authorize("RIDER"),
  markOrderPickedUpController
);

router.post(
  "/orders/:orderId/complete",
  authenticate,
  authorize("RIDER"),
  completeAssignedOrderController
);

export default router;
