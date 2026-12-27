import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Radio, RefreshCw, UserRound, WifiOff, XCircle } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import {
  ErrorState,
  InlineAlert,
  OrderStatusText,
  Skeleton
} from "../../components/ui/Feedback";
import { OrderProgressTimeline } from "../../components/tracking/OrderProgressTimeline";
import { TrackingCoordinateMap } from "../../components/tracking/TrackingCoordinateMap";
import { useOrderTracking } from "../../hooks/useOrderTracking";
import { cancelOrderApi, getOrderApi } from "../../services/api/endpoints";
import { ApiError } from "../../services/api/client";
import { useAuth } from "../../app/providers/AuthProvider";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { upsertStoredOrderRef } from "../../utils/storage";
import {
  canCustomerCancelOrder,
  formatCapacity,
  formatCoord,
  formatDateTimeShort,
  formatOrderPaymentLabel,
  formatRelativeTime,
  shortenId
} from "../../utils/format";
import { isValidUuid } from "../../utils/validation";
import type { Order, StreamConnectionState } from "../../types/orders";

function ConnectionBadge({ state }: { state: StreamConnectionState }) {
  const map: Record<StreamConnectionState, { label: string; dot: string; text: string }> = {
    idle: { label: "Idle", dot: "bg-[var(--text-muted)]", text: "text-[var(--text-muted)]" },
    connecting: { label: "Connecting…", dot: "bg-[var(--status-warning)]", text: "text-[var(--status-warning)]" },
    live: { label: "Live stream connected", dot: "bg-[var(--status-success)]", text: "text-[var(--status-success)]" },
    reconnecting: { label: "Reconnecting…", dot: "bg-[var(--status-warning)]", text: "text-[var(--status-warning)]" },
    completed: { label: "Tracking complete", dot: "bg-[var(--text-muted)]", text: "text-[var(--text-secondary)]" },
    error: { label: "Stream disconnected", dot: "bg-[var(--status-error)]", text: "text-[var(--status-error)]" },
    rate_limited: { label: "Stream limit reached", dot: "bg-[var(--status-warning)]", text: "text-[var(--status-warning)]" },
    unauthorized: { label: "Unauthorized", dot: "bg-[var(--status-error)]", text: "text-[var(--status-error)]" },
    forbidden: { label: "Forbidden", dot: "bg-[var(--status-error)]", text: "text-[var(--status-error)]" },
    not_found: { label: "Order not found", dot: "bg-[var(--status-error)]", text: "text-[var(--status-error)]" }
  };
  const info = map[state];
  return (
    <span className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap ${info.text}`}>
      <span
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${info.dot} ${state === "live" ? "animate-pulse" : ""}`}
      />
      <span>{info.label}</span>
    </span>
  );
}

export function OrderTrackingPage() {
  const { id } = useParams<{ id: string }>();
  const validId = id && isValidUuid(id) ? id : undefined;
  const { user } = useAuth();
  const { notify } = useNotifications();
  const queryClient = useQueryClient();

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const orderQuery = useQuery({
    queryKey: ["order", validId],
    queryFn: async () => (await getOrderApi(validId!)).data,
    enabled: Boolean(validId),
    staleTime: 10_000
  });

  const handleOrderSync = useCallback(
    (synced: Order) => {
      queryClient.setQueryData(["order", synced.id], synced);
      if (user) {
        upsertStoredOrderRef(user.id, {
          id: synced.id,
          addedAt: synced.createdAt,
          lastKnownStatus: synced.status,
          itemCount: synced.items.length,
          requiredCapacity: synced.requiredCapacity,
          deliveryLatitude: synced.deliveryLatitude,
          deliveryLongitude: synced.deliveryLongitude
        });
      }
    },
    [queryClient, user]
  );

  useEffect(() => {
    if (orderQuery.data && user) {
      handleOrderSync(orderQuery.data);
    }
  }, [orderQuery.data, user, handleOrderSync]);

  const tracking = useOrderTracking(validId, handleOrderSync);

  const order = orderQuery.data;
  const currentStatus = tracking.snapshot?.status ?? order?.status;
  const assignedRider = tracking.snapshot?.assignedRider ?? null;
  const riderLocation = assignedRider?.location ?? null;
  const etaMinutes = tracking.snapshot?.etaMinutes ?? null;
  const avgSpeed = tracking.snapshot?.averageSpeedKmh ?? 25;

  const handleCancelOrder = async () => {
    if (!validId) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelOrderApi(validId);
      setCancelOpen(false);
      notify({
        kind: "warning",
        category: "cancellation",
        title: "Order cancelled",
        message: `Order ${shortenId(validId, 8, 4)} has been cancelled.`,
        dedupeKey: `order-${validId}-cancelled-action`
      });
      await orderQuery.refetch();
      tracking.reconnect();
    } catch (err) {
      setCancelError(
        err instanceof ApiError ? err.userMessage : "Unable to cancel order."
      );
    } finally {
      setCancelling(false);
    }
  };

  if (!validId) {
    return (
      <AppShell title="Live tracking" breadcrumb="Customer workspace / Tracking">
        <Panel>
          <ErrorState
            title="Invalid order ID"
            message="The order identifier in the URL is not a valid UUID."
          />
          <div className="flex justify-center pb-8">
            <Link to="/customer/orders">
              <Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to orders
              </Button>
            </Link>
          </div>
        </Panel>
      </AppShell>
    );
  }

  return (
    <AppShell
      title={`Order ${shortenId(validId, 8, 4)}`}
      breadcrumb="Customer workspace / Live tracking"
      headerActions={
        <div className="flex items-center gap-3">
          <ConnectionBadge state={tracking.connectionState} />
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => {
              void orderQuery.refetch();
              tracking.reconnect();
            }}
          >
            Sync
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/customer/orders"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to order history</span>
          </Link>
          <div className="sm:hidden">
            <ConnectionBadge state={tracking.connectionState} />
          </div>
        </div>

        {tracking.connectionDetail &&
        tracking.connectionState !== "live" &&
        tracking.connectionState !== "completed" ? (
          <InlineAlert
            kind={tracking.connectionState === "reconnecting" ? "warning" : "error"}
            title="Live stream notice"
            message={tracking.connectionDetail}
            action={
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<WifiOff className="h-3.5 w-3.5" />}
                onClick={tracking.reconnect}
              >
                Reconnect
              </Button>
            }
          />
        ) : null}

        {cancelError ? <InlineAlert kind="error" message={cancelError} /> : null}

        {orderQuery.isLoading ? (
          <Panel className="p-6 space-y-4">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-64 w-full" />
          </Panel>
        ) : orderQuery.isError ? (
          <Panel>
            <ErrorState
              title="Order unavailable"
              message={
                orderQuery.error instanceof ApiError
                  ? orderQuery.error.userMessage
                  : "Unable to load order details."
              }
              onRetry={() => void orderQuery.refetch()}
            />
          </Panel>
        ) : order ? (
          <>
            {/* Status & ETA overview */}
            <Panel>
              <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="font-mono text-sm font-medium text-[var(--text-primary)] break-all">
                      {order.id}
                    </p>
                    {currentStatus ? <OrderStatusText status={currentStatus} /> : null}
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Created {formatDateTimeShort(order.createdAt)}
                    {tracking.lastEventAt
                      ? ` · Updated ${formatRelativeTime(tracking.lastEventAt, nowMs)}`
                      : ""}
                  </p>
                </div>

                {currentStatus && canCustomerCancelOrder(currentStatus) ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<XCircle className="h-4 w-4 text-[var(--status-error)]" />}
                    onClick={() => setCancelOpen(true)}
                  >
                    Cancel order
                  </Button>
                ) : null}
              </div>

              <div className="p-5">
                {currentStatus ? <OrderProgressTimeline status={currentStatus} /> : null}
              </div>
            </Panel>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              {/* Coordinate plot */}
              <div className="lg:col-span-8 space-y-4">
                <TrackingCoordinateMap
                  destination={{
                    latitude: order.deliveryLatitude,
                    longitude: order.deliveryLongitude
                  }}
                  riderLocation={riderLocation}
                  riderName={assignedRider?.name ?? null}
                  etaMinutes={etaMinutes}
                  averageSpeedKmh={avgSpeed}
                />

                <Panel>
                  <PanelHeader
                    title="Order items"
                    description={`${order.items.length} line item${order.items.length === 1 ? "" : "s"} · ${formatCapacity(order.requiredCapacity)} total capacity units`}
                  />
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {order.items.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="flex items-center justify-between gap-4 px-5 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text-primary)] truncate">
                            {item.name}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] tabular-nums">
                            {formatCapacity(item.capacityUnits)} capacity unit
                            {item.capacityUnits === 1 ? "" : "s"} each
                          </p>
                        </div>
                        <span className="font-mono text-xs font-medium tabular-nums text-[var(--text-primary)] shrink-0">
                          ×{item.quantity}
                        </span>
                      </div>
                    ))}
                  </div>
                </Panel>
              </div>

              {/* ETA + Rider info sidebar */}
              <div className="lg:col-span-4 space-y-6">
                <Panel>
                  <PanelHeader title="Payment" />
                  <div className="space-y-1 p-5">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {formatOrderPaymentLabel(order.paymentRequired, order.paymentStatus)}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {order.paymentRequired
                        ? "Online payment status for this order."
                        : order.paymentStatus === "PAID"
                          ? "Cash collection was confirmed at delivery."
                          : "Pay when your order is delivered."}
                    </p>
                  </div>
                </Panel>
                <Panel className="p-5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">Estimated arrival</p>
                  {etaMinutes !== null ? (
                    <>
                      <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
                        ~{etaMinutes} min
                      </p>
                      <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                        Straight-line Haversine estimate at {avgSpeed} km/h. Not route- or
                        traffic-aware.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mt-2 text-lg font-semibold text-[var(--text-primary)]">
                        Unavailable
                      </p>
                      <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                        ETA appears once a rider is assigned and has submitted a fresh location
                        (within the last 60 seconds).
                      </p>
                    </>
                  )}
                </Panel>

                <Panel>
                  <PanelHeader title="Assigned rider" />
                  <div className="p-5 space-y-3">
                    {assignedRider ? (
                      <>
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                            <UserRound className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                              {assignedRider.name || "Assigned rider"}
                            </p>
                            <p className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                              {shortenId(assignedRider.id, 8, 4)}
                            </p>
                          </div>
                        </div>

                        <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-1 text-xs">
                          <div className="flex justify-between gap-2 py-2.5">
                            <dt className="text-[var(--text-secondary)]">Availability</dt>
                            <dd className="font-medium text-[var(--text-primary)]">
                              {assignedRider.availabilityStatus ?? "Unknown"}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-2 py-2.5">
                            <dt className="text-[var(--text-secondary)]">Last location update</dt>
                            <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                              {riderLocation
                                ? formatRelativeTime(riderLocation.recordedAt, nowMs)
                                : "Unavailable"}
                            </dd>
                          </div>
                          {riderLocation ? (
                            <div className="flex justify-between gap-2 py-2.5">
                              <dt className="text-[var(--text-secondary)]">Coordinates</dt>
                              <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                                {formatCoord(riderLocation.latitude, 4)},{" "}
                                {formatCoord(riderLocation.longitude, 4)}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      </>
                    ) : (
                      <div className="flex items-start gap-3 text-sm text-[var(--text-secondary)]">
                        <Radio className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        <p className="text-xs leading-relaxed">
                          No rider is currently assigned to this order. When a rider accepts an
                          offer, their details will appear here automatically.
                        </p>
                      </div>
                    )}
                  </div>
                </Panel>
              </div>
            </div>
          </>
        ) : null}
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this order?"
        description="Pending dispatch offers will be cancelled and any active rider assignment will be released immediately. Orders cannot be cancelled after pickup."
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        variant="danger"
        loading={cancelling}
        onConfirm={() => void handleCancelOrder()}
        onCancel={() => setCancelOpen(false)}
      />
    </AppShell>
  );
}
