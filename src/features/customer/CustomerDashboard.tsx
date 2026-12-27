import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { ArrowRight, Bell, MapPin, PackagePlus, Radio, Search } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import {
  EmptyState,
  OrderStatusText,
  Skeleton
} from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { useNotifications } from "../../app/providers/NotificationProvider";
import { CustomerSupportPanel } from "../../components/support/CustomerSupportPanel";
import { getOrderApi } from "../../services/api/endpoints";
import { getStoredOrderRefs } from "../../utils/storage";
import {
  formatCapacity,
  formatCoord,
  formatDateTimeShort,
  isTerminalOrderStatus,
  shortenId
} from "../../utils/format";
import { isValidUuid } from "../../utils/validation";
import type { Order } from "../../types/orders";

export function CustomerDashboard() {
  const { user } = useAuth();
  const { unreadCount, setCenterOpen } = useNotifications();
  const navigate = useNavigate();
  const [lookupId, setLookupId] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);

  const refs = useMemo(
    () => (user ? getStoredOrderRefs(user.id).slice(0, 6) : []),
    [user]
  );

  const orderQueries = useQueries({
    queries: refs.map((ref) => ({
      queryKey: ["order", ref.id],
      queryFn: async () => (await getOrderApi(ref.id)).data,
      staleTime: 15_000,
      refetchInterval: 10_000
    }))
  });

  const orders: Order[] = orderQueries
    .map((q) => q.data)
    .filter((item): item is Order => Boolean(item));
  const isLoadingAny = orderQueries.some((q) => q.isLoading);
  const activeOrder = orders.find((o) => !isTerminalOrderStatus(o.status)) ?? null;

  const handleTrackLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = lookupId.trim();
    if (!isValidUuid(cleaned)) {
      setLookupError("Enter a valid order UUID.");
      return;
    }
    setLookupError(null);
    navigate(`/customer/orders/${cleaned}`);
  };

  return (
    <AppShell
      title={`Welcome, ${user?.name?.split(" ")[0] ?? "Customer"}`}
      breadcrumb="Customer workspace / Overview"
      headerActions={
        <Link to="/customer/order/new">
          <Button size="sm" leftIcon={<PackagePlus className="h-4 w-4" />}>
            New order
          </Button>
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Quick summary strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Panel className="p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Saved order references</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {refs.length}
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Synced individually from GET /api/orders/:id
            </p>
          </Panel>

          <Panel className="p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Active delivery</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {isLoadingAny ? (
                <Skeleton className="h-7 w-28" />
              ) : activeOrder ? (
                <OrderStatusText status={activeOrder.status} className="text-sm font-semibold" />
              ) : (
                "None"
              )}
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
              {activeOrder
                ? `Order ${shortenId(activeOrder.id)}`
                : "No in-progress order in your recent list"}
            </p>
          </Panel>

          <Panel className="p-5 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--text-muted)]">Unread notifications</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
                {unreadCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCenterOpen(true)}
              className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer w-fit"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open notification center</span>
            </button>
          </Panel>
        </div>

        {/* Active order highlight + Quick lookup */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <Panel className="lg:col-span-7 flex flex-col">
            <PanelHeader
              title="Current active order"
              description="Live status retrieved from the Tomato Live API"
              actions={
                activeOrder ? (
                  <Link to={`/customer/orders/${activeOrder.id}`}>
                    <Button size="sm" leftIcon={<Radio className="h-3.5 w-3.5" />}>
                      Track live
                    </Button>
                  </Link>
                ) : null
              }
            />
            {isLoadingAny && !activeOrder ? (
              <div className="space-y-3 p-5">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-72" />
                <Skeleton className="h-10 w-36" />
              </div>
            ) : activeOrder ? (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-sm font-medium text-[var(--text-primary)] tabular-nums">
                      {activeOrder.id}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Placed {formatDateTimeShort(activeOrder.createdAt)} ·{" "}
                      {activeOrder.items.length} line item
                      {activeOrder.items.length === 1 ? "" : "s"} ·{" "}
                      {formatCapacity(activeOrder.requiredCapacity)} capacity units
                    </p>
                  </div>
                  <OrderStatusText status={activeOrder.status} />
                </div>

                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] border-t border-[var(--border-subtle)] pt-3">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    {formatCoord(activeOrder.deliveryLatitude, 5)},{" "}
                    {formatCoord(activeOrder.deliveryLongitude, 5)}
                  </span>
                </div>

                <p className="text-xs text-[var(--text-muted)]">
                  Open live tracking to stream real-time rider assignment, location updates, and
                  approximate ETA via SSE.
                </p>
              </div>
            ) : (
              <EmptyState
                icon={<PackagePlus className="h-5 w-5" />}
                title="No active orders"
                description="Place a new delivery order or enter an existing order UUID to follow live dispatch progress."
                action={
                  <Link to="/customer/order/new">
                    <Button leftIcon={<PackagePlus className="h-4 w-4" />}>Place an order</Button>
                  </Link>
                }
              />
            )}
          </Panel>

          <Panel className="lg:col-span-5 flex flex-col">
            <PanelHeader
              title="Open order by ID"
              description="Retrieve any order belonging to your account"
            />
            <form onSubmit={handleTrackLookup} className="flex flex-1 flex-col justify-between p-5 gap-4">
              <Input
                label="Order UUID"
                placeholder="00000000-0000-4000-8000-000000000000"
                value={lookupId}
                error={lookupError ?? undefined}
                onChange={(e) => setLookupId(e.target.value)}
                className="font-mono text-xs"
                hint="Because the backend exposes GET /api/orders/:id, you can open orders from any device by UUID."
              />
              <Button type="submit" variant="secondary" leftIcon={<Search className="h-4 w-4" />}>
                View &amp; track order
              </Button>
            </form>
          </Panel>
        </div>

        {/* AI customer support */}
        <CustomerSupportPanel
          orders={orders}
          defaultOrderId={activeOrder?.id ?? orders[0]?.id ?? null}
        />

        {/* Recent orders */}
        <Panel>
          <PanelHeader
            title="Recent orders"
            description="Orders saved locally in this browser for your customer account"
            actions={
              <Link to="/customer/orders">
                <Button variant="ghost" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                  View all
                </Button>
              </Link>
            }
          />
          {refs.length === 0 ? (
            <EmptyState
              title="No orders recorded yet"
              description="Orders you create here or look up by ID are saved to this device so you can return to live tracking easily."
              className="py-10"
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {orders.map((order) => (
                <Link
                  key={order.id}
                  to={`/customer/orders/${order.id}`}
                  className="flex flex-col gap-2 px-5 py-3.5 transition-colors hover:bg-[var(--bg-subtle)]/60 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-medium text-[var(--text-primary)] truncate tabular-nums">
                      {shortenId(order.id, 12, 6)}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {formatDateTimeShort(order.createdAt)} · {order.items.length} item
                      {order.items.length === 1 ? "" : "s"} ·{" "}
                      {formatCapacity(order.requiredCapacity)} units
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <OrderStatusText status={order.status} />
                    <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  </div>
                </Link>
              ))}
              {!isLoadingAny && orders.length === 0 ? (
                <p className="px-5 py-6 text-sm text-[var(--text-secondary)]">
                  Saved order IDs could not be loaded from the API. Check your connection or open
                  Order History to retry.
                </p>
              ) : null}
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
