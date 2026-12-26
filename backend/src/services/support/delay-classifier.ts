import type {
  DelayAssessment,
  SupportOrderFacts
} from "../../types/support/support.types";

export const DEFAULT_PICKUP_DELAY_THRESHOLD_MINUTES = 15;
export const DEFAULT_DELIVERY_DELAY_THRESHOLD_MINUTES = 30;

export interface DelayThresholds {
  pickupDelayThresholdMinutes: number;
  deliveryDelayThresholdMinutes: number;
}

const parsePositiveThreshold = (
  raw: string | undefined,
  fallback: number,
  name: string
): number => {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive finite number`);
  }
  return value;
};

export const getDelayThresholds = (
  env: NodeJS.ProcessEnv = process.env
): DelayThresholds => ({
  pickupDelayThresholdMinutes: parsePositiveThreshold(
    env.PICKUP_DELAY_THRESHOLD_MINUTES,
    DEFAULT_PICKUP_DELAY_THRESHOLD_MINUTES,
    "PICKUP_DELAY_THRESHOLD_MINUTES"
  ),
  deliveryDelayThresholdMinutes: parsePositiveThreshold(
    env.DELIVERY_DELAY_THRESHOLD_MINUTES,
    DEFAULT_DELIVERY_DELAY_THRESHOLD_MINUTES,
    "DELIVERY_DELAY_THRESHOLD_MINUTES"
  )
});

const minutesBetween = (fromIso: string, now: Date): number | null => {
  const fromMs = Date.parse(fromIso);
  if (!Number.isFinite(fromMs)) {
    return null;
  }
  const elapsedMinutes = (now.getTime() - fromMs) / 60_000;
  return elapsedMinutes >= 0 ? Math.floor(elapsedMinutes) : 0;
};

export const classifyOrderDelay = (
  facts: Omit<SupportOrderFacts, "delay" | "unavailableFields">,
  now: Date = new Date(),
  thresholds: DelayThresholds = getDelayThresholds()
): DelayAssessment => {
  const { order, assignment, dispatch, tracking } = facts;

  if (order.status === "DELIVERED") {
    return {
      code: "NONE",
      isDelayed: false,
      summary: "Order has already been delivered.",
      evidence: ["order.status=DELIVERED"]
    };
  }

  if (order.status === "CANCELLED") {
    return {
      code: "ORDER_CANCELLED",
      isDelayed: false,
      summary: "Order has been cancelled and is no longer being fulfilled.",
      evidence: ["order.status=CANCELLED"]
    };
  }

  if (order.status === "CREATED" && order.paymentRequired) {
    if (order.paymentStatus === "FAILED") {
      return {
        code: "PAYMENT_FAILED",
        isDelayed: true,
        summary:
          "Order cannot be dispatched because the latest payment attempt failed.",
        evidence: [
          "order.status=CREATED",
          "order.paymentStatus=FAILED",
          "order.paymentRequired=true"
        ]
      };
    }

    if (order.paymentStatus !== "PAID") {
      return {
        code: "PAYMENT_PENDING",
        isDelayed: true,
        summary:
          "Order is waiting for confirmed payment before dispatch can begin.",
        evidence: [
          "order.status=CREATED",
          `order.paymentStatus=${order.paymentStatus}`,
          "order.paymentRequired=true"
        ]
      };
    }
  }

  if (order.status === "READY_FOR_DISPATCH") {
    if (dispatch.latestAttemptStatus === "FAILED" || dispatch.outboxHasError) {
      const evidence = ["order.status=READY_FOR_DISPATCH"];
      if (dispatch.latestAttemptStatus === "FAILED") {
        evidence.push("dispatch.latestAttemptStatus=FAILED");
      }
      if (dispatch.outboxHasError) {
        evidence.push(`dispatch.outboxAttempts=${dispatch.outboxAttempts}`);
        evidence.push("dispatch.outboxHasError=true");
      }
      return {
        code: "DISPATCH_FAILURE",
        isDelayed: true,
        summary:
          "Dispatch encountered an internal processing failure while attempting to assign a rider.",
        evidence
      };
    }

    if (dispatch.pendingOffers > 0) {
      return {
        code: "AWAITING_RIDER_ACCEPTANCE",
        isDelayed: true,
        summary:
          "Delivery offers have been sent and the order is waiting for a rider to accept.",
        evidence: [
          "order.status=READY_FOR_DISPATCH",
          `dispatch.pendingOffers=${dispatch.pendingOffers}`
        ]
      };
    }

    if (dispatch.expiredOffers > 0) {
      return {
        code: "OFFER_EXPIRED_REDISPATCHING",
        isDelayed: true,
        summary:
          "Previous rider offer(s) expired without acceptance and the order requires redispatch.",
        evidence: [
          "order.status=READY_FOR_DISPATCH",
          `dispatch.expiredOffers=${dispatch.expiredOffers}`,
          `dispatch.pendingOffers=${dispatch.pendingOffers}`
        ]
      };
    }

    if (dispatch.latestAttemptStatus === "NO_RIDER") {
      return {
        code: "NO_ELIGIBLE_RIDER",
        isDelayed: true,
        summary:
          "No eligible available rider with sufficient capacity and fresh location was found during the latest dispatch attempt.",
        evidence: [
          "order.status=READY_FOR_DISPATCH",
          "dispatch.latestAttemptStatus=NO_RIDER",
          `dispatch.totalAttempts=${dispatch.totalAttempts}`
        ]
      };
    }

    return {
      code: "DISPATCH_PENDING",
      isDelayed: true,
      summary:
        "Order is ready for dispatch and waiting for rider matching to complete.",
      evidence: [
        "order.status=READY_FOR_DISPATCH",
        `dispatch.outboxStatus=${dispatch.outboxStatus ?? "MISSING"}`,
        `dispatch.totalAttempts=${dispatch.totalAttempts}`
      ]
    };
  }

  if (order.status === "ASSIGNED" || order.status === "PICKED_UP") {
    const activeAssignment =
      assignment && assignment.status === "ACTIVE" ? assignment : null;

    if (activeAssignment) {
      if (activeAssignment.riderLocationFreshness === "MISSING") {
        return {
          code: "RIDER_LOCATION_UNAVAILABLE",
          isDelayed: true,
          summary:
            "A rider is assigned, but no rider location update has been recorded yet so ETA cannot be calculated.",
          evidence: [
            `order.status=${order.status}`,
            "rider.locationFreshness=MISSING"
          ]
        };
      }

      if (activeAssignment.riderLocationFreshness === "STALE") {
        const evidence = [
          `order.status=${order.status}`,
          "rider.locationFreshness=STALE"
        ];
        if (activeAssignment.locationAgeSeconds !== null) {
          evidence.push(
            `rider.locationAgeSeconds=${activeAssignment.locationAgeSeconds}`
          );
        }
        return {
          code: "RIDER_LOCATION_STALE",
          isDelayed: true,
          summary:
            "A rider is assigned, but the rider's last location update is stale (older than 60 seconds), so live ETA is currently unavailable.",
          evidence
        };
      }

      const elapsedMinutes = minutesBetween(activeAssignment.assignedAt, now);
      if (
        order.status === "ASSIGNED" &&
        elapsedMinutes !== null &&
        elapsedMinutes >= thresholds.pickupDelayThresholdMinutes
      ) {
        return {
          code: "EXTENDED_PICKUP_WAIT",
          isDelayed: true,
          summary: `Order has been assigned for ${elapsedMinutes} minutes without pickup confirmation.`,
          evidence: [
            "order.status=ASSIGNED",
            `minutesSinceAssigned=${elapsedMinutes}`,
            `pickupDelayThresholdMinutes=${thresholds.pickupDelayThresholdMinutes}`
          ]
        };
      }

      if (
        order.status === "PICKED_UP" &&
        elapsedMinutes !== null &&
        elapsedMinutes >= thresholds.deliveryDelayThresholdMinutes
      ) {
        return {
          code: "EXTENDED_DELIVERY_WAIT",
          isDelayed: true,
          summary: `Order has been in transit for ${elapsedMinutes} minutes since rider assignment.`,
          evidence: [
            "order.status=PICKED_UP",
            `minutesSinceAssigned=${elapsedMinutes}`,
            `deliveryDelayThresholdMinutes=${thresholds.deliveryDelayThresholdMinutes}`
          ]
        };
      }

      return {
        code: "NONE",
        isDelayed: false,
        summary:
          order.status === "PICKED_UP"
            ? "Order has been picked up and is actively being tracked."
            : "A rider is assigned with a fresh location update.",
        evidence: [
          `order.status=${order.status}`,
          `rider.locationFreshness=${activeAssignment.riderLocationFreshness}`,
          tracking.etaMinutes !== null
            ? `tracking.etaMinutes=${tracking.etaMinutes}`
            : "tracking.etaMinutes=null"
        ]
      };
    }

    return {
      code: "UNKNOWN",
      isDelayed: true,
      summary:
        "Order is marked active for delivery, but no active rider assignment record was found.",
      evidence: [`order.status=${order.status}`, "assignment.active=false"]
    };
  }

  return {
    code: "UNKNOWN",
    isDelayed: false,
    summary: "Insufficient system data to classify delay status.",
    evidence: [`order.status=${order.status}`]
  };
};

export const getUnavailableFields = (
  facts: Omit<SupportOrderFacts, "delay" | "unavailableFields">
): string[] => {
  const unavailable: string[] = [];

  if (facts.order.totalAmount === null) {
    unavailable.push("order.totalAmount");
  }

  if (facts.order.paidAt === null) {
    unavailable.push("order.paidAt");
  }

  const activeAssignment =
    facts.assignment && facts.assignment.status === "ACTIVE"
      ? facts.assignment
      : null;

  if (!activeAssignment) {
    unavailable.push("assignedRider");
    unavailable.push("riderLocation");
    unavailable.push("etaMinutes");
  } else {
    if (!activeAssignment.riderName) {
      unavailable.push("assignedRider.name");
    }
    if (
      activeAssignment.riderLocationFreshness !== "FRESH" ||
      facts.tracking.assignedRider?.location === null
    ) {
      unavailable.push("riderLocation");
    }
    if (facts.tracking.etaMinutes === null) {
      unavailable.push("etaMinutes");
    }
  }

  // Exact promised/scheduled delivery timestamps are not stored in the schema.
  unavailable.push("promisedDeliveryTime");
  // Pickup completion timestamp is not stored separately in the orders/assignments schema.
  if (facts.order.status === "PICKED_UP" || facts.order.status === "DELIVERED") {
    unavailable.push("pickedUpAt");
  }

  return unavailable;
};
