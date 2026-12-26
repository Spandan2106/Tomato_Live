import { useCallback, useEffect, useRef, useState } from "react";
import { startOrderTrackingStream, type TrackingStreamController } from "../services/api/trackingStream";
import { getOrderApi } from "../services/api/endpoints";
import type { Order, StreamConnectionState, TrackingSnapshot } from "../types/orders";
import { ORDER_STATUS_LABELS, isTerminalOrderStatus } from "../utils/format";
import { useNotifications } from "../app/providers/NotificationProvider";
import { useAuth } from "../app/providers/AuthProvider";
import { getStoredToken } from "../utils/storage";

interface UseOrderTrackingResult {
  snapshot: TrackingSnapshot | null;
  connectionState: StreamConnectionState;
  connectionDetail: string | null;
  lastEventAt: string | null;
  lastHeartbeatAt: string | null;
  reconnect: () => void;
}

export function useOrderTracking(
  orderId: string | undefined,
  onOrderSync?: (order: Order) => void
): UseOrderTrackingResult {
  const [snapshot, setSnapshot] = useState<TrackingSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<StreamConnectionState>("idle");
  const [connectionDetail, setConnectionDetail] = useState<string | null>(null);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);

  const controllerRef = useRef<TrackingStreamController | null>(null);
  const lastStatusRef = useRef<string | null>(null);
  const lastRiderIdRef = useRef<string | null>(null);
  const wasReconnectingRef = useRef(false);
  const onOrderSyncRef = useRef(onOrderSync);

  const { notify } = useNotifications();
  const { logout } = useAuth();

  useEffect(() => {
    onOrderSyncRef.current = onOrderSync;
  }, [onOrderSync]);

  const refreshOrderSnapshot = useCallback(async (id: string) => {
    try {
      const response = await getOrderApi(id);
      onOrderSyncRef.current?.(response.data);
    } catch {
      // Handled gracefully by primary query/stream state
    }
  }, []);

  useEffect(() => {
    if (!orderId) {
      setSnapshot(null);
      setConnectionState("idle");
      setConnectionDetail(null);
      return;
    }

    lastStatusRef.current = null;
    lastRiderIdRef.current = null;
    wasReconnectingRef.current = false;

    const controller = startOrderTrackingStream(orderId, {
      onStateChange: (state, detail) => {
        setConnectionState(state);
        setConnectionDetail(detail ?? null);
        if (state === "reconnecting") {
          wasReconnectingRef.current = true;
        } else if (state === "live" && wasReconnectingRef.current) {
          wasReconnectingRef.current = false;
          void refreshOrderSnapshot(orderId);
        }
      },
      onSnapshot: (next, eventType) => {
        setSnapshot(next);
        setLastEventAt(new Date().toISOString());

        const prevStatus = lastStatusRef.current;
        const prevRiderId = lastRiderIdRef.current;

        if (eventType === "tracking") {
          if (prevStatus && prevStatus !== next.status) {
            const label = ORDER_STATUS_LABELS[next.status] ?? next.status;
            notify({
              kind:
                next.status === "CANCELLED"
                  ? "warning"
                  : next.status === "DELIVERED"
                    ? "success"
                    : "info",
              category:
                next.status === "CANCELLED"
                  ? "cancellation"
                  : next.status === "DELIVERED"
                    ? "delivery"
                    : next.status === "ASSIGNED"
                      ? "dispatch"
                      : "order",
              title: `Order ${label}`,
              message: `Order ${orderId.slice(0, 8)} is now ${label.toLowerCase()}.`,
              dedupeKey: `order-${orderId}-status-${next.status}`,
              actionHref: `/customer/orders/${orderId}`,
              actionLabel: "Track order"
            });
            void refreshOrderSnapshot(orderId);
          }

          if (!prevRiderId && next.assignedRider?.id) {
            notify({
              kind: "info",
              category: "dispatch",
              title: "Rider assigned",
              message: next.assignedRider.name
                ? `${next.assignedRider.name} is assigned to your order.`
                : "A rider has been assigned to your order.",
              dedupeKey: `order-${orderId}-rider-${next.assignedRider.id}`,
              actionHref: `/customer/orders/${orderId}`,
              actionLabel: "View tracking"
            });
          }
        }

        lastStatusRef.current = next.status;
        lastRiderIdRef.current = next.assignedRider?.id ?? null;

        if (isTerminalOrderStatus(next.status)) {
          setConnectionState("completed");
        }
      },
      onComplete: (reason) => {
        if (reason === "order_unavailable") {
          setConnectionDetail("Order is no longer available for tracking.");
        } else {
          setConnectionDetail(null);
        }
        void refreshOrderSnapshot(orderId);
      },
      onHeartbeat: () => {
        setLastHeartbeatAt(new Date().toISOString());
      },
      onUnauthorized: (rejectedToken) => {
        if (rejectedToken && getStoredToken() === rejectedToken) {
          logout("Your session has expired. Please sign in again.");
        }
      }
    });

    controllerRef.current = controller;

    return () => {
      controller.stop();
      controllerRef.current = null;
    };
  }, [orderId, notify, logout, refreshOrderSnapshot]);

  const reconnect = useCallback(() => {
    controllerRef.current?.reconnectNow();
    if (orderId) {
      void refreshOrderSnapshot(orderId);
    }
  }, [orderId, refreshOrderSnapshot]);

  return {
    snapshot,
    connectionState,
    connectionDetail,
    lastEventAt,
    lastHeartbeatAt,
    reconnect
  };
}
