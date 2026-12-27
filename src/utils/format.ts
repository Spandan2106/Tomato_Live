import type { OrderStatus, PaymentStatus } from "../types/orders";

export function shortenId(id: string, head = 8, tail = 4): string {
  if (!id || id.length <= head + tail + 1) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "Unavailable";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Invalid time";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(date);
}

export function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(date);
}

export function formatRelativeTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "Never";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Unknown";
  const diffSec = Math.round((nowMs - ts) / 1000);
  if (diffSec < 5) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatCountdown(expiresAtIso: string, nowMs = Date.now()): {
  label: string;
  remainingMs: number;
  expired: boolean;
} {
  const target = Date.parse(expiresAtIso);
  if (!Number.isFinite(target)) {
    return { label: "Unknown", remainingMs: 0, expired: true };
  }
  const remainingMs = Math.max(0, target - nowMs);
  if (remainingMs <= 0) {
    return { label: "Expired", remainingMs: 0, expired: true };
  }
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return {
    label: mins > 0 ? `${mins}m ${String(secs).padStart(2, "0")}s` : `${secs}s`,
    remainingMs,
    expired: false
  };
}

export function formatCoord(value: number | string | null | undefined, digits = 5): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return num.toFixed(digits);
}

export function formatCapacity(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return Number.isInteger(num) ? `${num}` : num.toFixed(3).replace(/\.?0+$/, "");
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  CREATED: "Order Created",
  READY_FOR_DISPATCH: "Awaiting Rider",
  ASSIGNED: "Rider Assigned",
  PICKED_UP: "Picked Up",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled"
};

export function isTerminalOrderStatus(status: OrderStatus | string): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === "CREATED" || status === "READY_FOR_DISPATCH" || status === "ASSIGNED";
}

export function formatOrderPaymentLabel(
  paymentRequired: boolean,
  paymentStatus: PaymentStatus
): string {
  const method = paymentRequired ? "Online Payment" : "Cash on Delivery";
  const status = paymentStatus === "PAID"
    ? "Paid"
    : paymentStatus === "FAILED"
      ? "Failed"
      : "Pending";
  return `${method} — ${status}`;
}
