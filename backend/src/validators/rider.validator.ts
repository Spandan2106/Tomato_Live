import {
  UpdateRiderLocationInput,
  UpdateRiderAvailabilityInput,
  UpdateRiderCapacityInput
} from "../types/riders/rider.types";

export const validateRiderLocation = (
  body: unknown
):
  | { success: true; data: UpdateRiderLocationInput }
  | { success: false; message: string } => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { success: false, message: "Invalid request body" };
  }

  const input = body as Record<string, unknown>;
  const { latitude, longitude, recordedAt } = input;

  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    return { success: false, message: "Invalid latitude" };
  }

  if (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { success: false, message: "Invalid longitude" };
  }

  // Require ISO 8601 timestamp with an explicit timezone.
  const isoTimestampPattern =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

  if (
    typeof recordedAt !== "string" ||
    !isoTimestampPattern.test(recordedAt)
  ) {
    return { success: false, message: "Invalid recordedAt timestamp" };
  }

  const timestamp = Date.parse(recordedAt);

  if (!Number.isFinite(timestamp)) {
    return { success: false, message: "Invalid recordedAt timestamp" };
  }

  // Allow 30 seconds of clock difference.
  if (timestamp > Date.now() + 30_000) {
    return {
      success: false,
      message: "Location timestamp cannot be in the future"
    };
  }

  return {
    success: true,
    data: { latitude, longitude, recordedAt }
  };
};

export const validateRiderAvailability = (
  body: unknown
):
  | { success: true; data: UpdateRiderAvailabilityInput }
  | { success: false; message: string } => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { success: false, message: "Invalid request body" };
  }

  const input = body as Record<string, unknown>;

