import { BarChart3, ClipboardList, Users } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { EmptyState, InlineAlert } from "../../components/ui/Feedback";

export function AdminOrdersPage() {
  return (
    <AppShell title="Order management" breadcrumb="Admin workspace / Orders">
      <div className="space-y-5">
        <InlineAlert
          kind="info"
          message="The Tomato Live backend currently restricts GET /api/orders/:id to owning customers and does not expose an administrative order list or search API."
        />
        <Panel>
          <PanelHeader
            title="All platform orders"
            description="Requires a backend admin orders endpoint"
          />
          <EmptyState
            icon={<ClipboardList className="h-5 w-5" />}
            title="Admin order API unavailable"
            description="No placeholder orders or synthetic dispatch logs are rendered. To enable global search, filtering, and pagination here, expose an authenticated ADMIN list endpoint on the backend."
          />
        </Panel>
      </div>
    </AppShell>
  );
}

export function AdminRidersPage() {
  return (
    <AppShell title="Rider management" breadcrumb="Admin workspace / Riders">
      <div className="space-y-5">
        <InlineAlert
          kind="info"
          message="Rider creation and approval are performed through the trusted operator CLI command on the backend rather than a REST endpoint."
        />
        <Panel>
          <PanelHeader
            title="Fleet directory & approval"
            description="Operator provisioning workflow"
          />
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="Rider management REST API unavailable"
            description="Run npm run provision:user from the backend directory with DATABASE_URL configured to create approved riders or approve existing rider accounts. Approval actions are intentionally not mocked in the browser."
          />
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
