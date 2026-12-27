import { Request, Response } from "express";
import { getRiderPendingOffers } from "../../services/dispatch/rider-offer.service";

export const getRiderOffersController = async (
  req: Request,
  res: Response
) => {
  try {
    const riderId = req.user?.id;

    if (!riderId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const offers = await getRiderPendingOffers(riderId);

    return res.status(200).set("Cache-Control", "no-store").json({
      success: true,
      count: offers.length,
      data: offers
    });
  } catch (error) {
    console.error("Get rider offers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve rider offers"
    });
  }
};