export interface EvaluatorActorsInput {
  riders: number;
  restaurants: number;
  customers: number;
  near?: {
    lat: number;
    lng: number;
  };
  rider_capacity?: number;
}

type ValidationResult =
  | { success: true; data: EvaluatorActorsInput }
  | { success: false; message: string };

const MAX_ACTORS_PER_ROLE = 10;
const MAX_TOTAL_ACTORS = 20;
const MAX_RIDER_CAPACITY = 999999999.999;

const isValidCount = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= MAX_ACTORS_PER_ROLE;

const isValidRiderCapacity = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value > 0 &&
  value <= MAX_RIDER_CAPACITY &&
  Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-7;

export const validateEvaluatorActors = (
  body: unknown
): ValidationResult => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { success: false, message: "Invalid request body" };
  }

  const input = body as Record<string, unknown>;
  const { riders, restaurants, customers } = input;
  if (
    !isValidCount(riders) ||
    !isValidCount(restaurants) ||
    !isValidCount(customers) ||
    riders + restaurants + customers < 1 ||
    riders + restaurants + customers > MAX_TOTAL_ACTORS
  ) {
    return {
      success: false,
      message: `Actor counts must be non-negative integers, no more than ${MAX_ACTORS_PER_ROLE} per role and ${MAX_TOTAL_ACTORS} total`
    };
  }

  let near: EvaluatorActorsInput["near"];
  if (input.near !== undefined) {
    if (!input.near || typeof input.near !== "object" || Array.isArray(input.near)) {
      return { success: false, message: "near must contain valid lat and lng coordinates" };
    }

    const coordinates = input.near as Record<string, unknown>;
    if (
      typeof coordinates.lat !== "number" ||
      !Number.isFinite(coordinates.lat) ||
      coordinates.lat < -90 ||
      coordinates.lat > 90 ||
      typeof coordinates.lng !== "number" ||
      !Number.isFinite(coordinates.lng) ||
      coordinates.lng < -180 ||
      coordinates.lng > 180
    ) {
      return { success: false, message: "near must contain valid lat and lng coordinates" };
    }
    near = { lat: coordinates.lat, lng: coordinates.lng };
  }

  let riderCapacity: number | undefined;
  if (riders > 0) {
    const capacity = input.rider_capacity;
    if (!isValidRiderCapacity(capacity)) {
      return {
        success: false,
        message: "rider_capacity must be positive with at most 3 decimal places"
      };
    }
    if (!near) {
      return { success: false, message: "near coordinates are required when provisioning riders" };
    }
    riderCapacity = capacity;
  } else if (input.rider_capacity !== undefined) {
    const capacity = input.rider_capacity;
    if (!isValidRiderCapacity(capacity)) {
      return {
        success: false,
        message: "rider_capacity must be positive with at most 3 decimal places"
      };
    }
    riderCapacity = capacity;
  }

  return {
    success: true,
    data: {
      riders,
      restaurants,
      customers,
      ...(near ? { near } : {}),
      ...(riderCapacity !== undefined ? { rider_capacity: riderCapacity } : {})
    }
  };
};
