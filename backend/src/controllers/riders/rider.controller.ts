import { Request, Response } from "express";
import { validateRiderLocation } from "../../validators/rider.validator";
import { updateRiderLocation } from "../../services/riders/rider.service";
import { validateRiderAvailability } from "../../validators/rider.validator";
import { updateRiderAvailability } from "../../services/riders/rider.service";
import { validateRiderCapacity } from "../../validators/rider.validator";
import { updateRiderCapacity } from "../../services/riders/rider.service";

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

export const updateRiderAvailabilityController = async (
  req: Request,
  res: Response
) => {
  try {
    const validation = validateRiderAvailability(req.body);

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

    const result = await updateRiderAvailability(
      riderId,
      validation.data.status
    );

    if (result === "RIDER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Rider profile not found"
      });
    }

    if (result === "ACTIVE_ASSIGNMENT_EXISTS") {
      return res.status(409).json({
        success: false,
        message: "Cannot go offline while delivery work is active"
      });
    }

    if (result === "CAPACITY_FULL") {
      return res.status(409).json({
        success: false,
        message: "Cannot become available while capacity is full"
      });
    }

    if (result === "LOCATION_REQUIRED") {
      return res.status(409).json({
        success: false,
        message: "Submit a fresh location before going available"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Rider availability updated successfully",
      data: {
        status: validation.data.status
      }
    });
  } catch (error) {
    console.error("Rider availability update error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update rider availability"
    });
  }
};

// Additional controller for updating rider capacity
export const updateRiderCapacityController = async (
  req: Request,
  res: Response
) => {
  try {
    const validation = validateRiderCapacity(req.body);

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

    const result = await updateRiderCapacity(
      riderId,
      validation.data.maxCapacity
    );

    if (result === "RIDER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Rider profile not found"
      });
    }

    if (result === "CAPACITY_BELOW_CURRENT_LOAD") {
      return res.status(409).json({
        success: false,
        message: "Maximum capacity cannot be lower than current load"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Rider capacity updated successfully",
      data: {
        maxCapacity: validation.data.maxCapacity
      }
    });
  } catch (error) {
    console.error("Rider capacity update error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update rider capacity"
    });
  }
};
