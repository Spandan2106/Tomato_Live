import { CreateOrderInput } from "../types/orders/order.types";

type ValidationResult =
  | { success: true; data: CreateOrderInput }
  | { success: false; message: string };

export const validateCreateOrder = (body: unknown): ValidationResult => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { success: false, message: "Invalid request body" };
  }
  const { deliveryLatitude, deliveryLongitude, items } = body as Record<string, unknown>;
  if (typeof deliveryLatitude !== "number" || !Number.isFinite(deliveryLatitude) ||
      deliveryLatitude < -90 || deliveryLatitude > 90 ||
      typeof deliveryLongitude !== "number" || !Number.isFinite(deliveryLongitude) ||
      deliveryLongitude < -180 || deliveryLongitude > 180) {
    return { success: false, message: "Invalid delivery coordinates" };
  }

  if (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { success: false, message: "Invalid delivery longitude" };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { success: false, message: "At least one order item is required" };
  }

  for (const item of items) {
    if (!item || typeof item !== "object") {
      return { success: false, message: "Invalid order item" };
    }

    const currentItem = item as Record<string, unknown>;

    if (
      typeof currentItem.name !== "string" ||
      currentItem.name.trim().length === 0
    ) {
      return { success: false, message: "Each item must have a valid name" };
    }

    if (
      typeof currentItem.quantity !== "number" ||
      !Number.isInteger(currentItem.quantity) ||
      currentItem.quantity <= 0
    ) {
      return { success: false, message: "Item quantity must be a positive integer" };
    }

    if (
      typeof currentItem.capacityUnits !== "number" ||
      !Number.isFinite(currentItem.capacityUnits) ||
      currentItem.capacityUnits <= 0
    ) {
      return { success: false, message: "Item capacity must be greater than zero" };
    }
  }

  return {
    success: true,
    data: {
      deliveryLatitude: latitude,
      deliveryLongitude: longitude,
      items: items.map((item) => {
        const currentItem = item as Record<string, unknown>;

        return {
          name: (currentItem.name as string).trim(),
          quantity: currentItem.quantity as number,
          capacityUnits: currentItem.capacityUnits as number
        };
      })
    }
  };
};
