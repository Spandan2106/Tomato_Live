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
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
    return { success: false, message: "Provide between 1 and 50 menu items" };
  }
  const seen = new Set<string>();
  const validated: CreateOrderInput["items"] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") return { success: false, message: "Invalid menu item" };
    const { menuItemId, quantity } = item as Record<string, unknown>;
    if (typeof menuItemId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(menuItemId) ||
        typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) {
      return { success: false, message: "Each item needs a valid menu ID and quantity from 1 to 100" };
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
