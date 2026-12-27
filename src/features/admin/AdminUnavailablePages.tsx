import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, CheckCircle2, ClipboardList, Users } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { EmptyState, InlineAlert } from "../../components/ui/Feedback";
import { Button } from "../../components/ui/Button";
import {
  approveAdminRiderApi,
  getAdminAnalyticsApi,
  getAdminOrdersApi,
  getAdminRidersApi
} from "../../services/api/endpoints";
import { formatCapacity } from "../../utils/format";

export function AdminOrdersPage() {
  const orders = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: async ({ signal }) => (await getAdminOrdersApi(signal)).data
  });
  return (
    <AppShell title="Order management" breadcrumb="Admin workspace / Orders">
      <div className="space-y-5">
        <Panel>
          <PanelHeader title="All platform orders" description="Latest 100 real orders" />
          {orders.isLoading ? <p className="p-5 text-sm">Loading orders…</p> : null}
          {orders.isError ? <InlineAlert kind="error" message="Unable to load orders." /> : null}
          {!orders.isLoading && !orders.isError && orders.data?.length === 0
            ? <EmptyState icon={<ClipboardList />} title="No orders" description="No orders have been created yet." />
            : null}
          {orders.data?.length ? <div className="divide-y divide-[var(--border-subtle)]">
            {orders.data.map(order => <div key={order.id} className="grid gap-2 p-5 sm:grid-cols-[1fr_auto]">
              <div>
                <p className="font-medium">{order.customerName}</p>
                <p className="text-xs text-[var(--text-muted)]">{order.customerEmail}</p>
                <p className="mt-1 break-all font-mono text-xs">{order.id}</p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-sm">{order.status}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {formatCapacity(Number(order.requiredCapacity))} units
                  {order.totalAmount !== null ? ` · ₹${Number(order.totalAmount).toFixed(2)}` : ""}
                </p>
              </div>
            </div>)}
          </div> : null}
        </Panel>
      </div>
    </AppShell>
  );
}

export function AdminRidersPage() {
  const queryClient = useQueryClient();
  const riders = useQuery({
    queryKey: ["admin", "riders"],
    queryFn: async ({ signal }) => (await getAdminRidersApi(signal)).data
  });
  const approve = useMutation({
    mutationFn: approveAdminRiderApi,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["admin", "riders"] })
  });
  return (
    <AppShell title="Rider management" breadcrumb="Admin workspace / Riders">
      <div className="space-y-5">
        <Panel>
          <PanelHeader title="Fleet directory & approval" description="Latest 200 provisioned riders" />
          {riders.isLoading ? <p className="p-5 text-sm">Loading riders…</p> : null}
          {riders.isError ? <InlineAlert kind="error" message="Unable to load riders." /> : null}
          {!riders.isLoading && !riders.isError && riders.data?.length === 0
            ? <EmptyState icon={<Users />} title="No riders" description="Provision riders through the trusted CLI." />
            : null}
          {riders.data?.length ? <div className="divide-y divide-[var(--border-subtle)]">
            {riders.data.map(rider => <div key={rider.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium">{rider.name}</p>
                <p className="text-xs text-[var(--text-muted)]">{rider.email}</p>
                <p className="mt-1 text-xs">
                  {rider.availabilityStatus === "AVAILABLE" && !rider.locationFresh
                    ? "OFFLINE (stale location)"
                    : rider.availabilityStatus}
                  {" · "}{formatCapacity(Number(rider.currentLoad))}/{formatCapacity(Number(rider.maxCapacity))} units
                </p>
              </div>
              {rider.approved
                ? <span className="flex items-center gap-1 text-xs text-[var(--status-success)]"><CheckCircle2 className="h-4 w-4" /> Approved</span>
                : <Button size="sm" loading={approve.isPending && approve.variables === rider.id}
                    onClick={() => approve.mutate(rider.id)}>Approve rider</Button>}
            </div>)}
          </div> : null}
        </Panel>
      </div>
    </AppShell>
  );
}

export function AdminAnalyticsPage() {
  const analytics = useQuery({
    queryKey: ["admin", "analytics"],
    queryFn: async ({ signal }) => (await getAdminAnalyticsApi(signal)).data,
    refetchInterval: 15_000
  });
  const summary = analytics.data?.summary;

  return (
    <AppShell title="Analytics" breadcrumb="Admin workspace / Analytics">
      <div className="space-y-5">
        {analytics.isLoading ? (
          <p className="text-sm text-[var(--text-secondary)]">Loading analytics…</p>
        ) : null}
        {analytics.isError ? (
          <InlineAlert kind="error" message="Unable to load analytics from the API." />
        ) : null}
        {summary ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Total orders", summary.totalOrders.toLocaleString()],
                ["Active orders", summary.activeOrders.toLocaleString()],
                ["Delivered orders", summary.deliveredOrders.toLocaleString()],
                [
                  "Delivered order value",
                  `₹${Number(summary.deliveredOrderValue).toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}`
                ]
              ].map(([label, value]) => (
                <Panel key={label} className="p-5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
                  <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
                    {value}
                  </p>
                </Panel>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel>
                <PanelHeader
                  title="Rider fleet"
                  description={`${summary.approvedRiders} of ${summary.totalRiders} riders approved`}
                />
                <p className="px-5 pb-5 text-sm text-[var(--text-secondary)]">
                  {summary.availableRiders.toLocaleString()} active, approved riders with a
                  location update in the last 60 seconds are currently available.
                </p>
              </Panel>
              <Panel>
                <PanelHeader
                  title="Orders by status"
                  description={`${summary.cancelledOrders.toLocaleString()} cancelled orders`}
                />
                {analytics.data?.ordersByStatus.length ? (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {analytics.data.ordersByStatus.map(({ status, count }) => (
                      <div key={status} className="flex justify-between px-5 py-3 text-sm">
                        <span>{status.replaceAll("_", " ")}</span>
                        <span className="font-mono tabular-nums">{count.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="p-5 text-sm text-[var(--text-secondary)]">No orders yet.</p>
                )}
              </Panel>
            </div>
            <Panel>
              <PanelHeader
                title="Daily order volume"
                description="Actual order counts and order value for the last seven calendar days"
              />
              <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 px-5 pb-3 text-xs font-medium text-[var(--text-muted)]">
                <span>Date</span>
                <span className="text-right">Orders</span>
                <span className="text-right">Order value</span>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {analytics.data?.dailyOrders.map(({ date, count, orderValue }) => (
                  <div
                    key={date}
                    className="grid grid-cols-[1fr_auto_auto] gap-x-4 px-5 py-3 text-sm"
                  >
                    <span>{date}</span>
                    <span className="text-right font-mono tabular-nums">
                      {count.toLocaleString()}
                    </span>
                    <span className="text-right font-mono tabular-nums">
                      ₹{Number(orderValue).toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          </>
        ) : null}
        <Panel>
          <PanelHeader
            title="Delivery & dispatch analytics"
            description="Metrics are calculated from PostgreSQL orders and rider records"
          />
          {analytics.data ? (
            <p className="flex items-center gap-2 p-5 text-sm text-[var(--text-secondary)]">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              No estimated or synthetic values are included.
            </p>
          ) : analytics.isError ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="Analytics unavailable"
              description="Check the admin API and database connection, then reload this page."
            />
          ) : null}
        </Panel>
      </div>
    </AppShell>
  );
}
