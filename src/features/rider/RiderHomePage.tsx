import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ClipboardList,
  LocateFixed,
  Navigation,
  Power,
  RefreshCw,
  ShieldAlert
} from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { InlineAlert, Skeleton } from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { useGeolocation } from "../../hooks/useGeolocation";
import {
  getRiderOffersApi,
  updateRiderAvailabilityApi,
  updateRiderLocationApi
} from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import { useRiderSession } from "./useRiderSession";
import {
  formatCapacity,
  formatCoord,
  formatDateTimeShort,
  formatRelativeTime,
  shortenId
} from "../../utils/format";
import type { RiderAvailabilityStatus } from "../../types/riders";
import { isRiderLocationFresh } from "../../utils/rider-location";

export function RiderHomePage() {
  const { user } = useAuth();
  const { notify } = useNotifications();
  const {
    session,
    recordAvailability,
    recordLocationSent
  } = useRiderSession();

  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const locationUploadRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const offersQuery = useQuery({
    queryKey: ["rider", "offers"],
    queryFn: () => getRiderOffersApi(),
    refetchInterval: 20_000
  });

  const sendCoords = useCallback(
    async (latitude: number, longitude: number, recordedAt: string) => {
      setLocationBusy(true);
      setLocationError(null);
      try {
        await updateRiderLocationApi({ latitude, longitude, recordedAt });
        recordLocationSent(latitude, longitude, recordedAt);
        notify({
          kind: "success",
          category: "system",
          title: "Location updated",
          message: `Shared ${formatCoord(latitude, 4)}, ${formatCoord(longitude, 4)}.`,
          toastOnly: true
        });
        return true;
      } catch (err) {
        setLocationError(
          err instanceof ApiError ? err.userMessage : "Failed to submit location update."
        );
        return false;
      } finally {
        setLocationBusy(false);
      }
    },
    [notify, recordLocationSent]
  );

  const geo = useGeolocation({
    minIntervalMs: 15_000,
    onReading: (reading) => {
      locationUploadRef.current = sendCoords(
        reading.latitude,
        reading.longitude,
        reading.recordedAt
      );
    }
  });

  const handleSetAvailability = async (next: RiderAvailabilityStatus) => {
    setAvailabilityLoading(true);
    setAvailabilityError(null);
    try {
      if (next === "AVAILABLE") {
        locationUploadRef.current = null;
        await geo.requestSingleReading();
        const locationUploaded = await locationUploadRef.current;
        if (!locationUploaded) {
          setAvailabilityError(
            "A fresh location could not be submitted. You remain offline."
          );
          return;
        }
      }

      await updateRiderAvailabilityApi({ status: next });
      recordAvailability(next);
      if (next === "AVAILABLE") {
        geo.startWatching();
      } else {
        geo.stopWatching();
      }
      notify({
        kind: next === "AVAILABLE" ? "success" : "info",
        category: "account",
        title: next === "AVAILABLE" ? "You are online" : "You are offline",
        message:
          next === "AVAILABLE"
            ? "You can now receive nearby dispatch offers while your location is fresh."
            : "You will not receive new dispatch offers.",
        toastOnly: true
      });
    } catch (err) {
      setAvailabilityError(
        err instanceof ApiError
          ? err.userMessage
          : next === "AVAILABLE"
            ? geo.error ?? "A fresh location is required to go online."
            : "Could not update availability."
      );
    } finally {
      setAvailabilityLoading(false);
    }
  };

  const handleShareOnce = async () => {
    try {
      await geo.requestSingleReading();
    } catch {
      // geo.error handles UI message
    }
  };

  const pendingApproval =
    offersQuery.error instanceof ApiError && offersQuery.error.status === 403;
  const activeDelivery = session.activeDeliveries[0] ?? null;
  const locationFresh = isRiderLocationFresh(session.lastLocationSentAt, nowMs);
  const riderOnline =
    session.availabilityStatus === "AVAILABLE" && locationFresh;

  return (
    <AppShell
      title={`Hi, ${user?.name?.split(" ")[0] ?? "Rider"}`}
      breadcrumb="Rider workspace / Home"
      headerActions={
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void offersQuery.refetch()}
        >
          Refresh offers
        </Button>
      }
    >
      <div className="space-y-5">
        {pendingApproval ? (
          <InlineAlert
            kind="warning"
            title="Rider account pending approval"
            message="The API rejected rider access (HTTP 403). Contact an operator to approve your account via the provisioning tool before accepting deliveries."
          />
        ) : null}

        {availabilityError ? (
          <InlineAlert kind="error" title="Availability update failed" message={availabilityError} />
        ) : null}

        {locationError || geo.error ? (
          <InlineAlert
            kind="error"
            title="Location update issue"
            message={locationError ?? geo.error ?? ""}
          />
        ) : null}

        {/* Mobile-first availability + live location card */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Panel className="p-5 lg:col-span-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[var(--text-muted)]">Availability status</p>
                <p className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                  {riderOnline
                    ? "Online (Available)"
                    : session.availabilityStatus === "AVAILABLE"
                      ? "Offline (stale location)"
                    : session.availabilityStatus === "OFFLINE"
                      ? "Offline"
                      : "Not set in this session"}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  A location older than 60 seconds makes you offline for dispatch.
                </p>
              </div>
              <Power
                className={`h-5 w-5 shrink-0 ${
                  riderOnline
                    ? "text-[var(--status-success)]"
                    : "text-[var(--text-muted)]"
                }`}
                aria-hidden="true"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <Button
                size="lg"
                variant={session.availabilityStatus === "AVAILABLE" ? "primary" : "secondary"}
                loading={availabilityLoading && session.availabilityStatus !== "AVAILABLE"}
                disabled={availabilityLoading}
                onClick={() => void handleSetAvailability("AVAILABLE")}
              >
                Go online
              </Button>
              <Button
                size="lg"
                variant={session.availabilityStatus === "OFFLINE" ? "danger" : "secondary"}
                loading={availabilityLoading && session.availabilityStatus !== "OFFLINE"}
                disabled={availabilityLoading}
                onClick={() => void handleSetAvailability("OFFLINE")}
              >
                Go offline
              </Button>
            </div>
          </Panel>

          <Panel className="p-5 lg:col-span-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[var(--text-muted)]">Location sharing</p>
                <p className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                  {geo.isWatching ? "Sharing active" : "Manual / paused"}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {session.lastLocationSentAt
                    ? `Last sent ${formatRelativeTime(session.lastLocationSentAt)} · ${formatCoord(session.lastLatitude, 4)}, ${formatCoord(session.lastLongitude, 4)}`
                    : "No location submitted from this browser yet. A location update within 60 seconds is required for dispatch."}
                </p>
              </div>
              <LocateFixed
                className={`h-5 w-5 shrink-0 ${
                  geo.isWatching ? "text-[var(--status-success)]" : "text-[var(--text-muted)]"
                }`}
                aria-hidden="true"
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                size="lg"
                variant="secondary"
                className="flex-1"
                loading={locationBusy}
                leftIcon={<LocateFixed className="h-4 w-4" />}
                onClick={() => void handleShareOnce()}
              >
                Send location now
              </Button>
              <Button
                size="lg"
                variant={geo.isWatching ? "danger" : "primary"}
                className="flex-1"
                onClick={() => (geo.isWatching ? geo.stopWatching() : geo.startWatching())}
              >
                {geo.isWatching ? "Stop sharing" : "Auto-share (15s)"}
              </Button>
            </div>

            {geo.permission === "denied" ? (
              <p className="text-xs text-[var(--status-error)]">
                Browser location permission is blocked. Enable it in site settings to share live
                coordinates.
              </p>
            ) : null}
          </Panel>
        </div>

        {/* Summary metrics */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Panel className="p-4 sm:p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Open offers</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {offersQuery.isLoading ? (
                <Skeleton className="h-7 w-12" />
              ) : offersQuery.isError ? (
                "—"
              ) : (
                offersQuery.data?.count ?? 0
              )}
            </p>
            <Link
              to="/rider/offers"
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
            >
              <span>Open offers</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Max capacity (local)</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {session.maxCapacity !== null ? formatCapacity(session.maxCapacity) : "Not set"}
            </p>
            <Link
              to="/rider/settings"
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
            >
              <span>Update capacity</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </Panel>

          <Panel className="col-span-2 sm:col-span-1 p-4 sm:p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Current server load</p>
            <p className="mt-1.5 text-lg font-semibold text-[var(--text-primary)]">Unavailable</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Not exposed by a rider GET endpoint.
            </p>
          </Panel>
        </div>

        {/* Active delivery card */}
        <Panel>
          <PanelHeader
            title="Current assigned delivery"
            description="Deliveries accepted from this browser session"
            actions={
              <Link to="/rider/delivery">
                <Button size="sm" variant="secondary">
                  Manage delivery
                </Button>
              </Link>
            }
          />
          {activeDelivery ? (
            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-sm font-medium text-[var(--text-primary)] break-all">
                  {activeDelivery.orderId}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Status: <strong className="text-[var(--text-primary)]">{activeDelivery.status}</strong>{" "}
                  · Updated {formatDateTimeShort(activeDelivery.updatedAt)}
                </p>
              </div>
              <Link to="/rider/delivery" className="shrink-0">
                <Button leftIcon={<Navigation className="h-4 w-4" />}>
                  {activeDelivery.status === "ASSIGNED" ? "Mark picked up" : "Complete delivery"}
                </Button>
              </Link>
            </div>
          ) : (
            <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    No active delivery saved locally
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Check Offers for incoming work, or open Delivery Workflow to enter an assigned
                    order UUID.
                  </p>
                </div>
              </div>
              <Link to="/rider/offers" className="shrink-0">
                <Button size="sm">View offers</Button>
              </Link>
            </div>
          )}
        </Panel>

        {/* Recent completed history (local) */}
        <Panel>
          <PanelHeader
            title="Recent deliveries (this device)"
            description="Completed deliveries confirmed by POST /api/riders/orders/:orderId/complete"
          />
          {session.completedDeliveries.length === 0 ? (
            <div className="flex items-center gap-2.5 px-5 py-6 text-xs text-[var(--text-secondary)]">
              <ShieldAlert className="h-4 w-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
              <span>No completed deliveries recorded on this device yet.</span>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {session.completedDeliveries.slice(0, 5).map((item) => (
                <div
                  key={item.orderId}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <span className="font-mono text-xs text-[var(--text-primary)] tabular-nums">
                    {shortenId(item.orderId, 10, 6)}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                    Delivered · {formatDateTimeShort(item.updatedAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
