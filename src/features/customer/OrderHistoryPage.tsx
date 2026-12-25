import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { ArrowRight, PackagePlus, RefreshCw, Search } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import {
  EmptyState,
  InlineAlert,
  OrderStatusText,
  Skeleton
} from "../../components/ui/Feedback";
import { useAuth } from "../../app/providers/AuthProvider";
import { getOrderApi } from "../../services/api/endpoints";
import { getStoredOrderRefs, upsertStoredOrderRef } from "../../utils/storage";
import {
  formatCapacity,
  formatCoord,
  formatDateTimeShort,
  shortenId
} from "../../utils/format";
import { isValidUuid } from "../../utils/validation";
import type { Order, OrderStatus } from "../../types/orders";

const STATUS_FILTERS: Array<{ value: "ALL" | OrderStatus; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "CREATED", label: "Created" },
  { value: "READY_FOR_DISPATCH", label: "Awaiting rider" },
  { value: "ASSIGNED", label: "Assigned" },
  { value: "PICKED_UP", label: "Picked up" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" }
];

export function OrderHistoryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [refs, setRefs] = useState(() => (user ? getStoredOrderRefs(user.id) : []));
  const [statusFilter, setStatusFilter] = useState<"ALL" | OrderStatus>("ALL");
  const [search, setSearch] = useState("");
  const [addUuid, setAddUuid] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const queries = useQueries({
    queries: refs.map((ref) => ({
      queryKey: ["order", ref.id],
      queryFn: async () => (await getOrderApi(ref.id)).data,
      staleTime: 15_000
    }))
  });

  const orders: Order[] = useMemo(
    () => queries.map((q) => q.data).filter((item): item is Order => Boolean(item)),
    [queries]
  );

  const filtered = useMemo(() => {
    return orders.filter((order) => {
      if (statusFilter !== "ALL" && order.status !== statusFilter) return false;
      if (search.trim() && !order.id.toLowerCase().includes(search.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [orders, statusFilter, search]);

  const isLoadingAny = queries.some((q) => q.isLoading);
  const failedCount = queries.filter((q) => q.isError).length;

  const handleRefreshAll = () => {
    queries.forEach((q) => void q.refetch());
  };

  const handleAddOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = addUuid.trim();
    if (!isValidUuid(cleaned)) {
      setAddError("Enter a valid order UUID.");
      return;
    }
    setAddError(null);
    setAdding(true);
    try {
      const response = await getOrderApi(cleaned);
      if (user) {
        const nextRefs = upsertStoredOrderRef(user.id, {
          id: response.data.id,
          addedAt: response.data.createdAt,
          lastKnownStatus: response.data.status,
          itemCount: response.data.items.length,
          requiredCapacity: response.data.requiredCapacity,
          deliveryLatitude: response.data.deliveryLatitude,
          deliveryLongitude: response.data.deliveryLongitude
        });
        setRefs(nextRefs);
      }
      setAddUuid("");
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Order could not be retrieved.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <AppShell
      title="Order history"
      breadcrumb="Customer workspace / Orders"
      headerActions={
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={handleRefreshAll}
          >
            Refresh
          </Button>
          <Link to="/customer/order/new">
            <Button size="sm" leftIcon={<PackagePlus className="h-4 w-4" />}>
              New order
            </Button>
          </Link>
        </div>
      }
    >
      <div className="space-y-5">
        <InlineAlert
          kind="info"
          message="The Tomato Live backend retrieves orders individually via GET /api/orders/:id without a list-all endpoint. Orders created or added here are indexed locally in this browser."
        />

        {/* Add existing order by UUID */}
        <Panel className="p-4 sm:p-5">
          <form onSubmit={handleAddOrder} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                label="Add an existing order by UUID"
                placeholder="00000000-0000-4000-8000-000000000000"
                value={addUuid}
                error={addError ?? undefined}
                onChange={(e) => setAddUuid(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <Button type="submit" variant="secondary" loading={adding} className="sm:mb-[1px]">
              Retrieve order
            </Button>
          </form>
        </Panel>

        <Panel>
          <PanelHeader
            title="Your orders"
            description={`${filtered.length} shown · ${refs.length} saved locally`}
            actions={
              <div className="w-full sm:w-56">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    placeholder="Filter by ID…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
              </div>
            }
          />

          <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)] px-5 py-2.5">
            {STATUS_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  statusFilter === opt.value
                    ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {failedCount > 0 ? (
            <div className="px-5 pt-4">
              <InlineAlert
                kind="warning"
                message={`${failedCount} saved order${failedCount === 1 ? "" : "s"} could not be loaded from the API.`}
              />
            </div>
          ) : null}

          {isLoadingAny && orders.length === 0 ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No matching orders"
              description={
                refs.length === 0
                  ? "Place your first order or retrieve an existing one by UUID."
                  : "No retrieved orders match your current search or status filter."
              }
              action={
                <Link to="/customer/order/new">
                  <Button leftIcon={<PackagePlus className="h-4 w-4" />}>Place an order</Button>
                </Link>
              }
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
                      <th className="px-5 py-3">Order ID</th>
                      <th className="px-5 py-3">Created</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Capacity</th>
                      <th className="px-5 py-3">Coordinates</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filtered.map((order) => (
                      <tr
                        key={order.id}
                        className="transition-colors hover:bg-[var(--bg-subtle)]/50 cursor-pointer"
                        onClick={() => navigate(`/customer/orders/${order.id}`)}
                      >
                        <td className="px-5 py-3.5 font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums">
                          {shortenId(order.id, 10, 6)}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-[var(--text-secondary)] tabular-nums">
                          {formatDateTimeShort(order.createdAt)}
                        </td>
                        <td className="px-5 py-3.5">
                          <OrderStatusText status={order.status} />
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-[var(--text-primary)]">
                          {formatCapacity(order.requiredCapacity)}
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                          {formatCoord(order.deliveryLatitude, 4)},{" "}
                          {formatCoord(order.deliveryLongitude, 4)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            to={`/customer/orders/${order.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
                          >
                            <span>Track</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="divide-y divide-[var(--border-subtle)] md:hidden">
                {filtered.map((order) => (
                  <Link
                    key={order.id}
                    to={`/customer/orders/${order.id}`}
                    className="block p-4 transition-colors hover:bg-[var(--bg-subtle)]/50 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums">
                        {shortenId(order.id, 10, 6)}
                      </span>
                      <OrderStatusText status={order.status} />
                    </div>
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span>{formatDateTimeShort(order.createdAt)}</span>
                      <span className="font-mono tabular-nums">
                        {formatCapacity(order.requiredCapacity)} units
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
