export type OrderStatus =
  | "CREATED"
  | "READY_FOR_DISPATCH"
  | "ASSIGNED"
  | "PICKED_UP"
  | "DELIVERED"
  | "CANCELLED";

export type PaymentStatus = "PENDING" | "PAID" | "FAILED";

export const ORDER_LIFECYCLE_STEPS: Exclude<OrderStatus, "CANCELLED">[] = [
  "CREATED",
  "READY_FOR_DISPATCH",
  "ASSIGNED",
  "PICKED_UP",
  "DELIVERED"
];

export interface OrderItem {
  menuItemId: string | null;
  name: string;
  quantity: number;
  capacityUnits: number;
  unitPrice: number | null;
  lineTotal: number | null;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  capacityUnits: number;
}

export interface CreateOrderPayload {
  deliveryLatitude: number;
  deliveryLongitude: number;
  items: { menuItemId: string; quantity: number }[];
}

export interface Order {
  id: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentRequired: boolean;
  requiredCapacity: number;
  totalAmount: number | null;
  deliveryLatitude: number;
  deliveryLongitude: number;
  createdAt: string;
  items: OrderItem[];
}

export interface CancelOrderResponseData {
  orderId: string;
  status: "CANCELLED";
}

export interface TrackingRiderLocation {
  latitude: number;
  longitude: number;
  recordedAt: string;
}

export interface TrackingAssignedRider {
  id: string;
  name: string | null;
  availabilityStatus: string | null;
  location: TrackingRiderLocation | null;
}

export interface TrackingSnapshot {
  orderId: string;
  status: OrderStatus;
  assignedRider: TrackingAssignedRider | null;
  etaMinutes: number | null;
  etaMethod: "straight_line_approximate";
  averageSpeedKmh: number;
}

export interface StoredOrderRef {
  id: string;
  addedAt: string;
  lastKnownStatus?: OrderStatus;
  itemCount?: number;
  requiredCapacity?: number;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
}

export type StreamConnectionState =
  | "idle"
  | "connecting"
  | "live"
  | "reconnecting"
  | "completed"
  | "error"
  | "rate_limited"
  | "unauthorized"
  | "forbidden"
  | "not_found";
