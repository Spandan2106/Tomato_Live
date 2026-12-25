import { useCallback, useState } from "react";
import { useAuth } from "../../app/providers/AuthProvider";
import {
  EMPTY_RIDER_SESSION,
  getStoredRiderSession,
  saveStoredRiderSession
} from "../../utils/storage";
import type {
  RiderActiveDeliveryRef,
  RiderAvailabilityStatus,
  RiderLocalSession
} from "../../types/riders";

export function useRiderSession() {
  const { user } = useAuth();
  const userId = user?.id;

  const [session, setSession] = useState<RiderLocalSession>(() =>
    userId ? getStoredRiderSession(userId) : EMPTY_RIDER_SESSION
  );

  const persist = useCallback(
    (updater: (prev: RiderLocalSession) => RiderLocalSession) => {
      setSession((prev) => {
        const next = updater(prev);
        if (userId) saveStoredRiderSession(userId, next);
        return next;
      });
    },
    [userId]
  );

  const recordAvailability = useCallback(
    (status: RiderAvailabilityStatus) => {
      persist((prev) => ({ ...prev, availabilityStatus: status }));
    },
    [persist]
  );

  const recordMaxCapacity = useCallback(
    (maxCapacity: number) => {
      persist((prev) => ({ ...prev, maxCapacity }));
    },
    [persist]
  );

  const recordLocationSent = useCallback(
    (latitude: number, longitude: number, recordedAt: string) => {
      persist((prev) => ({
        ...prev,
        lastLatitude: latitude,
        lastLongitude: longitude,
        lastLocationSentAt: recordedAt
      }));
    },
    [persist]
  );

  const addAcceptedDelivery = useCallback(
    (ref: RiderActiveDeliveryRef) => {
      persist((prev) => {
        const exists = prev.activeDeliveries.some((d) => d.orderId === ref.orderId);
        return {
          ...prev,
          activeDeliveries: exists
            ? prev.activeDeliveries.map((d) => (d.orderId === ref.orderId ? { ...d, ...ref } : d))
            : [ref, ...prev.activeDeliveries]
        };
      });
    },
    [persist]
  );

  const markDeliveryStatus = useCallback(
    (orderId: string, status: "PICKED_UP" | "DELIVERED") => {
      const nowIso = new Date().toISOString();
      persist((prev) => {
        if (status === "PICKED_UP") {
          const exists = prev.activeDeliveries.some((d) => d.orderId === orderId);
          return {
            ...prev,
            activeDeliveries: exists
              ? prev.activeDeliveries.map((d) =>
                  d.orderId === orderId ? { ...d, status: "PICKED_UP", updatedAt: nowIso } : d
                )
              : [
                  {
                    orderId,
                    status: "PICKED_UP",
                    acceptedAt: nowIso,
                    updatedAt: nowIso
                  },
                  ...prev.activeDeliveries
                ]
          };
        }

        const existing = prev.activeDeliveries.find((d) => d.orderId === orderId);
        const completedEntry: RiderActiveDeliveryRef = {
          ...(existing ?? { orderId, acceptedAt: nowIso }),
          status: "DELIVERED",
          updatedAt: nowIso
        };

        return {
          ...prev,
          activeDeliveries: prev.activeDeliveries.filter((d) => d.orderId !== orderId),
          completedDeliveries: [
            completedEntry,
            ...prev.completedDeliveries.filter((d) => d.orderId !== orderId)
          ].slice(0, 30)
        };
      });
    },
    [persist]
  );

  return {
    session,
    recordAvailability,
    recordMaxCapacity,
    recordLocationSent,
    addAcceptedDelivery,
    markDeliveryStatus
  };
}
