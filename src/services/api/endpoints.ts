import { apiRequest } from "./client";
import type {
  ApiEnvelope,
  AuthPayload,
  AuthenticatedUser,
  LoginRequest,
  RegisterCustomerRequest
} from "../../types/auth";
import type {
  CancelOrderResponseData,
  CreateOrderPayload,
  MenuItem,
  Order
} from "../../types/orders";
import type {
  RiderAvailabilityPayload,
  RiderCapacityPayload,
  RiderLocationPayload,
  RiderOffersResponse,
  RiderOrderTransitionData
} from "../../types/riders";
import type {
  HealthDbResponse,
  HealthLivenessResponse,
  HealthReadyResponse
} from "../../types/health";
import type {
  AskSupportRequest,
  AskSupportResponseData
} from "../../types/support";

// Auth & Users
export function registerCustomerApi(payload: RegisterCustomerRequest) {
  return apiRequest<ApiEnvelope<AuthPayload>>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({ ...payload, role: "CUSTOMER" }),
    skipAuth: true,
    suppressUnauthorizedEvent: true
  });
}

export function loginApi(payload: LoginRequest) {
  return apiRequest<ApiEnvelope<AuthPayload>>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuth: true,
    suppressUnauthorizedEvent: true
  });
}

export function getCurrentUserApi(signal?: AbortSignal) {
  return apiRequest<ApiEnvelope<AuthenticatedUser>>("/api/v1/users/me", {
    method: "GET",
    signal
  });
}

// Orders (Customer)
export function getMenuApi(signal?: AbortSignal) {
  return apiRequest<ApiEnvelope<MenuItem[]>>("/api/menu", { method: "GET", skipAuth: true, signal });
}

export function createOrderApi(payload: CreateOrderPayload, idempotencyKey: string) {
  return apiRequest<ApiEnvelope<Order>>("/api/orders", {
    method: "POST",
    headers: {
      "Idempotency-Key": idempotencyKey
    },
    body: JSON.stringify(payload)
  });
}

export function getOrderApi(orderId: string, signal?: AbortSignal) {
  return apiRequest<ApiEnvelope<Order>>(`/api/orders/${encodeURIComponent(orderId)}`, {
    method: "GET",
    cache: "no-store",
    signal
  });
}

export function cancelOrderApi(orderId: string) {
  return apiRequest<ApiEnvelope<CancelOrderResponseData>>(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    { method: "POST" }
  );
}

// Customer Support (Authenticated Customer)
export function askSupportApi(
  payload: AskSupportRequest,
  signal?: AbortSignal
) {
  return apiRequest<ApiEnvelope<AskSupportResponseData>>("/api/support/ask", {
    method: "POST",
    body: JSON.stringify(payload),
    signal
  });
}

// Riders (Approved Rider)
export function updateRiderLocationApi(payload: RiderLocationPayload) {
  return apiRequest<{ success: boolean; message: string }>("/api/riders/location", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateRiderAvailabilityApi(payload: RiderAvailabilityPayload) {
  return apiRequest<ApiEnvelope<RiderAvailabilityPayload>>("/api/riders/availability", {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function updateRiderCapacityApi(payload: RiderCapacityPayload) {
  return apiRequest<ApiEnvelope<RiderCapacityPayload>>("/api/riders/capacity", {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function getRiderOffersApi(signal?: AbortSignal) {
  return apiRequest<RiderOffersResponse>("/api/riders/offers", {
    method: "GET",
    cache: "no-store",
    signal
  });
}

export function acceptRiderOfferApi(offerId: string) {
  return apiRequest<{ success: boolean; message: string }>(
    `/api/riders/offers/${encodeURIComponent(offerId)}/accept`,
    { method: "POST" }
  );
}

export function pickupOrderApi(orderId: string) {
  return apiRequest<ApiEnvelope<RiderOrderTransitionData>>(
    `/api/riders/orders/${encodeURIComponent(orderId)}/pickup`,
    { method: "POST" }
  );
}

export function completeOrderApi(orderId: string, cashCollected: boolean) {
  return apiRequest<ApiEnvelope<RiderOrderTransitionData>>(
    `/api/riders/orders/${encodeURIComponent(orderId)}/complete`,
    {
      method: "POST",
      body: JSON.stringify({ cashCollected })
    }
  );
}

// Health
export function getHealthApi(signal?: AbortSignal) {
  return apiRequest<HealthLivenessResponse>("/health", {
    method: "GET",
    skipAuth: true,
    signal
  });
}

export function getHealthDbApi(signal?: AbortSignal) {
  return apiRequest<HealthDbResponse>("/health/db", {
    method: "GET",
    skipAuth: true,
    signal
  });
}

export function getHealthReadyApi(signal?: AbortSignal) {
  return apiRequest<HealthReadyResponse>("/health/ready", {
    method: "GET",
    skipAuth: true,
    signal
  });
}

// Admin
export interface AdminOrderRow {
  id: string;
  status: string;
  requiredCapacity: number | string;
  totalAmount: number | string | null;
  createdAt: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
}

export interface AdminRiderRow {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  approved: boolean;
  availabilityStatus: string;
  maxCapacity: number | string;
  currentLoad: number | string;
  latestLatitude: number | string | null;
  latestLongitude: number | string | null;
  locationFresh: boolean;
}

export interface AdminAnalyticsData {
  summary: {
    totalOrders: number;
    activeOrders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    deliveredOrderValue: string;
    totalRiders: number;
    approvedRiders: number;
    availableRiders: number;
  };
  ordersByStatus: { status: string; count: number }[];
  dailyOrders: { date: string; count: number; orderValue: string }[];
}

export function getAdminOrdersApi(signal?: AbortSignal) {
  return apiRequest<ApiEnvelope<AdminOrderRow[]>>("/api/v1/admin/orders", {
    method: "GET",
    signal
  });
}

export function getAdminRidersApi(signal?: AbortSignal) {
  return apiRequest<ApiEnvelope<AdminRiderRow[]>>("/api/v1/admin/riders", {
    method: "GET",
    signal
  });
}

export function getAdminAnalyticsApi(signal?: AbortSignal) {
  return apiRequest<ApiEnvelope<AdminAnalyticsData>>("/api/v1/admin/analytics", {
    method: "GET",
    signal
  });
}

export function approveAdminRiderApi(riderId: string) {
  return apiRequest<ApiEnvelope<{ id: string; approved: boolean }>>(
    `/api/v1/admin/riders/${encodeURIComponent(riderId)}/approve`,
    { method: "POST" }
  );
}
