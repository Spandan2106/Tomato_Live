import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, CheckCircle2, ClipboardList, Users } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { EmptyState, InlineAlert } from "../../components/ui/Feedback";
import { Button } from "../../components/ui/Button";
import {
  approveAdminRiderApi,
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
                <p className="mt-1 text-xs">{rider.availabilityStatus} · {formatCapacity(Number(rider.currentLoad))}/{formatCapacity(Number(rider.maxCapacity))} units</p>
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
  return (
    <AppShell title="Analytics" breadcrumb="Admin workspace / Analytics">
      <div className="space-y-5">
        <InlineAlert
          kind="info"
          message="No historical order volume, delivery time, or dispatch success analytics endpoints are implemented in the current backend."
        />
        <Panel>
          <PanelHeader
            title="Delivery & dispatch analytics"
            description="Historical metrics will render once backed by real API queries"
          />
          <EmptyState
            icon={<BarChart3 className="h-5 w-5" />}
            title="Analytics API not available"
            description="To preserve operational accuracy, no randomly generated charts or estimated KPIs are shown. Visit System Health to view real measured API, PostgreSQL, and Redis check latencies."
          />
        </Panel>
      </div>
    </AppShell>
  );
}
