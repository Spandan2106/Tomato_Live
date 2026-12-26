import pool from "../../config/database";
import { getTrackingOrders } from "../orders/order-tracking.repository";
import { buildTrackingSnapshot } from "../../services/orders/order-tracking.service";
import { isFreshLocation } from "../../services/orders/tracking-eta";
import {
  classifyOrderDelay,
  getUnavailableFields
} from "../../services/support/delay-classifier";
import type {
  RiderLocationFreshness,
  SupportAssignmentFact,
  SupportOrderFacts,
  SupportOrderItemFact
} from "../../types/support/support.types";

interface OrderDetailRow {
  id: string;
  status: string;
  payment_status: string;
  payment_required: boolean;
  paid_at: Date | string | null;
  total_amount: string | number | null;
  delivery_latitude: string | number;
  delivery_longitude: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface OrderItemRow {
  name: string;
  quantity: number;
  unit_price: string | number | null;
  line_total: string | number | null;
}

interface AssignmentRow {
  id: string;
  status: string;
  assigned_at: Date | string;
  ended_at: Date | string | null;
  rider_id: string;
  rider_name: string | null;
  rider_availability: string | null;
  latest_latitude: string | number | null;
  latest_longitude: string | number | null;
  last_location_at: Date | string | null;
}

interface DispatchSummaryRow {
  total_attempts: string | number;
  latest_attempt_status: string | null;
  latest_attempt_reason: string | null;
  latest_attempt_at: Date | string | null;
  pending_offers: string | number;
  expired_offers: string | number;
  declined_offers: string | number;
  accepted_offers: string | number;
  outbox_status: string | null;
  outbox_attempts: string | number | null;
  outbox_has_error: boolean | null;
}

const toIsoOrNull = (value: Date | string | null): string | null => {
  if (value === null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};

const toNumberOrNull = (value: string | number | null): number | null => {
  if (value === null) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const computeLocationFreshness = (
  row: AssignmentRow,
  now: Date
): { freshness: RiderLocationFreshness; ageSeconds: number | null } => {
  if (
    row.latest_latitude === null ||
    row.latest_longitude === null ||
    row.last_location_at === null
  ) {
    return { freshness: "MISSING", ageSeconds: null };
  }

  const point = {
    latitude: Number(row.latest_latitude),
    longitude: Number(row.latest_longitude)
  };
  const timestamp =
    row.last_location_at instanceof Date
      ? row.last_location_at.getTime()
      : Date.parse(row.last_location_at);

  if (!Number.isFinite(timestamp)) {
    return { freshness: "MISSING", ageSeconds: null };
  }

  const ageSeconds = Math.max(0, Math.floor((now.getTime() - timestamp) / 1000));
  const fresh = isFreshLocation(point, row.last_location_at, now);

  return {
    freshness: fresh ? "FRESH" : "STALE",
    ageSeconds
  };
};

export const getLatestCustomerOrderId = async (
  customerId: string
): Promise<string | null> => {
  const result = await pool.query<{ id: string }>(
    `SELECT id
     FROM orders
     WHERE customer_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [customerId]
  );

  return result.rows[0]?.id ?? null;
};

export const getSupportOrderFacts = async (
  orderId: string,
  customerId: string,
  now: Date = new Date()
): Promise<SupportOrderFacts | null> => {
  // Enforce strict ownership directly in the query so non-owned and missing orders behave identically.
  const orderResult = await pool.query<OrderDetailRow>(
    `SELECT
       id,
       status,
       payment_status,
       payment_required,
       paid_at,
       total_amount,
       delivery_latitude,
       delivery_longitude,
       created_at,
       updated_at
     FROM orders
     WHERE id = $1
       AND customer_id = $2`,
    [orderId, customerId]
  );

  const orderRow = orderResult.rows[0];
  if (!orderRow) {
    return null;
  }

  const [trackingRows, itemsResult, assignmentResult, dispatchResult] =
    await Promise.all([
      getTrackingOrders([{ orderId, customerId }]),
      pool.query<OrderItemRow>(
        `SELECT name, quantity, unit_price, line_total
         FROM order_items
         WHERE order_id = $1
         ORDER BY created_at ASC, id ASC`,
        [orderId]
      ),
      pool.query<AssignmentRow>(
        `SELECT
           a.id,
           a.status,
           a.assigned_at,
           a.ended_at,
           r.id AS rider_id,
           u.name AS rider_name,
           r.availability_status AS rider_availability,
           r.latest_latitude,
           r.latest_longitude,
           r.last_location_at
         FROM assignments a
         INNER JOIN riders r ON r.id = a.rider_id
         INNER JOIN users u ON u.id = r.id
         WHERE a.order_id = $1
         ORDER BY (a.status = 'ACTIVE') DESC, a.assigned_at DESC, a.id DESC
         LIMIT 1`,
        [orderId]
      ),
      pool.query<DispatchSummaryRow>(
        `SELECT
           COALESCE((SELECT COUNT(*) FROM dispatch_attempts da WHERE da.order_id = $1), 0) AS total_attempts,
           (SELECT da.status FROM dispatch_attempts da WHERE da.order_id = $1 ORDER BY da.started_at DESC, da.attempt_number DESC LIMIT 1) AS latest_attempt_status,
           (SELECT da.reason FROM dispatch_attempts da WHERE da.order_id = $1 ORDER BY da.started_at DESC, da.attempt_number DESC LIMIT 1) AS latest_attempt_reason,
           (SELECT da.started_at FROM dispatch_attempts da WHERE da.order_id = $1 ORDER BY da.started_at DESC, da.attempt_number DESC LIMIT 1) AS latest_attempt_at,
           COALESCE((SELECT COUNT(*) FROM dispatch_offers o WHERE o.order_id = $1 AND o.status = 'PENDING'), 0) AS pending_offers,
           COALESCE((SELECT COUNT(*) FROM dispatch_offers o WHERE o.order_id = $1 AND o.status = 'EXPIRED'), 0) AS expired_offers,
           COALESCE((SELECT COUNT(*) FROM dispatch_offers o WHERE o.order_id = $1 AND o.status = 'DECLINED'), 0) AS declined_offers,
           COALESCE((SELECT COUNT(*) FROM dispatch_offers o WHERE o.order_id = $1 AND o.status = 'ACCEPTED'), 0) AS accepted_offers,
           (SELECT ob.status FROM dispatch_outbox ob WHERE ob.order_id = $1 ORDER BY ob.created_at DESC LIMIT 1) AS outbox_status,
           (SELECT ob.attempts FROM dispatch_outbox ob WHERE ob.order_id = $1 ORDER BY ob.created_at DESC LIMIT 1) AS outbox_attempts,
           (SELECT (ob.last_error IS NOT NULL AND btrim(ob.last_error) <> '') FROM dispatch_outbox ob WHERE ob.order_id = $1 ORDER BY ob.created_at DESC LIMIT 1) AS outbox_has_error`,
        [orderId]
      )
    ]);

  const trackingRow = trackingRows[0];
  if (!trackingRow) {
    return null;
  }

  const tracking = buildTrackingSnapshot(trackingRow, now);

  const items: SupportOrderItemFact[] = itemsResult.rows.map(item => ({
    name: item.name,
    quantity: item.quantity,
    unitPrice: toNumberOrNull(item.unit_price),
    lineTotal: toNumberOrNull(item.line_total)
  }));

  const assignmentRow = assignmentResult.rows[0] ?? null;
  let assignment: SupportAssignmentFact | null = null;
  if (assignmentRow) {
    const locationMeta =
      assignmentRow.status === "ACTIVE"
        ? computeLocationFreshness(assignmentRow, now)
        : { freshness: "NOT_ASSIGNED" as const, ageSeconds: null };

    assignment = {
      id: assignmentRow.id,
      status: assignmentRow.status,
      assignedAt: toIsoOrNull(assignmentRow.assigned_at) ?? now.toISOString(),
      endedAt: toIsoOrNull(assignmentRow.ended_at),
      riderId: assignmentRow.rider_id,
      riderName: assignmentRow.rider_name,
      riderAvailabilityStatus:
        assignmentRow.status === "ACTIVE"
          ? tracking.assignedRider?.availabilityStatus ??
            assignmentRow.rider_availability
          : assignmentRow.rider_availability,
      riderLocationFreshness: locationMeta.freshness,
      lastLocationAt: toIsoOrNull(assignmentRow.last_location_at),
      locationAgeSeconds: locationMeta.ageSeconds
    };
  }

  const summary = dispatchResult.rows[0];
  const baseFacts: Omit<SupportOrderFacts, "delay" | "unavailableFields"> = {
    evaluatedAt: now.toISOString(),
    order: {
      id: orderRow.id,
      status: orderRow.status,
      paymentStatus: orderRow.payment_status,
      paymentRequired: orderRow.payment_required,
      paidAt: toIsoOrNull(orderRow.paid_at),
      totalAmount: toNumberOrNull(orderRow.total_amount),
      createdAt: toIsoOrNull(orderRow.created_at) ?? now.toISOString(),
      updatedAt: toIsoOrNull(orderRow.updated_at) ?? now.toISOString(),
      deliveryLatitude: Number(orderRow.delivery_latitude),
      deliveryLongitude: Number(orderRow.delivery_longitude),
      items
    },
    assignment,
    tracking,
    dispatch: {
      totalAttempts: Number(summary?.total_attempts ?? 0),
      latestAttemptStatus: summary?.latest_attempt_status ?? null,
      latestAttemptReason: summary?.latest_attempt_reason ?? null,
      latestAttemptAt: toIsoOrNull(summary?.latest_attempt_at ?? null),
      pendingOffers: Number(summary?.pending_offers ?? 0),
      expiredOffers: Number(summary?.expired_offers ?? 0),
      declinedOffers: Number(summary?.declined_offers ?? 0),
      acceptedOffers: Number(summary?.accepted_offers ?? 0),
      outboxStatus: summary?.outbox_status ?? null,
      outboxAttempts: Number(summary?.outbox_attempts ?? 0),
      outboxHasError: Boolean(summary?.outbox_has_error)
    }
  };

  return {
    ...baseFacts,
    delay: classifyOrderDelay(baseFacts, now),
    unavailableFields: getUnavailableFields(baseFacts)
  };
};
