import { Request, Response } from "express";
import { validateRiderLocation } from "../../validators/rider.validator";
import { updateRiderLocation } from "../../services/riders/rider.service";

export const updateRiderLocationController = async (
  req: Request,
  res: Response
) => {
  try {
    const validation = validateRiderLocation(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: validation.message
      });
    }

    const riderId = req.user?.id;

    if (!riderId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const result = await updateRiderLocation(
      riderId,
      validation.data
    );

    if (result === "RIDER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Rider profile not found"
      });
    }

    if (result === "STALE_LOCATION") {
      return res.status(409).json({
        success: false,
        message: "Location update is older than the latest recorded location"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Rider location updated successfully"
    });
  } catch (error) {
    console.error("Rider location update error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update rider location"
    });
  }
};
