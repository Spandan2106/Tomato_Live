
import { Request, Response } from "express";
import { acceptDispatchOffer } from "../../services/dispatch/offer-acceptance.service";

export const acceptOfferController = async (
  req: Request,
  res: Response
) => {
  try {
    const riderId = req.user?.id;
    const { offerId } = req.params;

    if (!riderId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    if (
      typeof offerId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offerId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid offer ID"
      });
    }

    const result = await acceptDispatchOffer(offerId, riderId);

    const responses: Record<string, { status: number; message: string }> = {
      ACCEPTED: {
        status: 200,
        message: "Offer accepted and order assigned successfully"
      },
      OFFER_NOT_FOUND: {
        status: 404,
        message: "Offer not found"
      },
      OFFER_EXPIRED: {
        status: 410,
        message: "Offer has expired"
      },
      OFFER_ALREADY_PROCESSED: {
        status: 409,
        message: "Offer has already been processed"
      },
      ORDER_NOT_AVAILABLE: {
        status: 409,
        message: "Order is no longer available"
      },
      RIDER_NOT_AVAILABLE: {
        status: 409,
        message: "Rider is unavailable or location is stale"
      },
      RIDER_INACTIVE: {
        status: 403,
        message: "You are not authorized to accept this offer"
      },
      RIDER_NOT_APPROVED: {
        status: 403,
        message: "Rider account is pending approval"
      },
      INSUFFICIENT_CAPACITY: {
        status: 409,
        message: "Insufficient rider capacity"
      }
    };

    const response = responses[result];

    return res.status(response.status).json({
      success: result === "ACCEPTED",
      message: response.message
    });
  } catch (error) {
    console.error("Offer acceptance error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to accept dispatch offer"
    });
  }
};
