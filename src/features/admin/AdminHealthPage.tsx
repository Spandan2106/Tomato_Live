import { RefreshCw } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader, ToggleSwitch } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { HealthStatusText, InlineAlert } from "../../components/ui/Feedback";
import { HealthLatencyChart } from "../../components/charts/HealthLatencyChart";
import { useHealthMonitor } from "../../hooks/useHealthMonitor";
import { formatDateTimeShort, formatTimestamp } from "../../utils/format";

const WORKERS = [
  {
    name: "Outbox publisher",
    script: "npm run start:publisher",
    description: "Publishes committed ORDER_CREATED outbox events into BullMQ."
  },
  {
    name: "Dispatch worker",
    script: "npm run start:dispatch-worker",
    description: "Selects nearby approved eligible riders and issues expiring offers."
  },
  {
    name: "Offer expiration worker",
    script: "npm run start:expiration-worker",
    description: "Expires unanswered offers and triggers safe redispatch."
  }
];

export function AdminHealthPage() {
  const { snapshot, history, isChecking, autoRefresh, setAutoRefresh, runCheck } =
    useHealthMonitor(15_000);

  return (
    <AppShell
      title="System health"
      breadcrumb="Admin workspace / System health"
      headerActions={
        <Button
          size="sm"
          loading={isChecking}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void runCheck()}
        >
          Check now
        </Button>
      }
    >
      <div className="space-y-6">
        <Panel className="px-5 py-3">
          <ToggleSwitch
            label="Auto-refresh every 15 seconds"
            description="Disabled by default to avoid unnecessary background requests."
            checked={autoRefresh}
            onChange={setAutoRefresh}
          />
        </Panel>

        {snapshot.errorSummary ? (
          <InlineAlert
            kind="error"
            title="Connectivity or readiness error"
            message={snapshot.errorSummary}
          />
        ) : null}

        <Panel>
          <PanelHeader
            title="Monitored endpoints"
            description={
              snapshot.lastCheckedAt
                ? `Last check: ${formatTimestamp(snapshot.lastCheckedAt)}`
                : "Running initial health checks…"
            }
          />
          <div className="divide-y divide-[var(--border-subtle)]">
            <div className="grid grid-cols-1 gap-2 px-5 py-4 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-4">
                <p className="text-sm font-medium text-[var(--text-primary)]">API Liveness</p>
                <p className="font-mono text-xs text-[var(--text-muted)]">GET /health</p>
              </div>
              <div className="sm:col-span-2">
                <HealthStatusText state={snapshot.apiState} />
              </div>
              <div className="sm:col-span-2 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {snapshot.apiLatencyMs !== null ? `${snapshot.apiLatencyMs} ms` : "—"}
              </div>
              <div className="sm:col-span-4 text-xs text-[var(--text-secondary)]">
                {snapshot.apiMessage}
                {snapshot.apiTimestamp ? ` · ${formatDateTimeShort(snapshot.apiTimestamp)}` : ""}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 px-5 py-4 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-4">
                <p className="text-sm font-medium text-[var(--text-primary)]">PostgreSQL</p>
                <p className="font-mono text-xs text-[var(--text-muted)]">GET /health/db</p>
              </div>
              <div className="sm:col-span-2">
                <HealthStatusText state={snapshot.dbState} />
              </div>
              <div className="sm:col-span-2 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {snapshot.dbLatencyMs !== null ? `${snapshot.dbLatencyMs} ms` : "—"}
              </div>
              <div className="sm:col-span-4 text-xs text-[var(--text-secondary)]">
                {snapshot.dbName ? `DB: ${snapshot.dbName}` : snapshot.dbMessage}
                {snapshot.dbTime ? ` · ${formatDateTimeShort(snapshot.dbTime)}` : ""}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 px-5 py-4 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-4">
                <p className="text-sm font-medium text-[var(--text-primary)]">Redis &amp; Readiness</p>
                <p className="font-mono text-xs text-[var(--text-muted)]">GET /health/ready</p>
              </div>
              <div className="sm:col-span-2">
                <HealthStatusText state={snapshot.readyState} />
              </div>
              <div className="sm:col-span-2 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {snapshot.readyLatencyMs !== null ? `${snapshot.readyLatencyMs} ms` : "—"}
              </div>
              <div className="sm:col-span-4 text-xs text-[var(--text-secondary)]">
                Redis: <strong className="text-[var(--text-primary)]">{snapshot.redisState}</strong>
              </div>
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="Response time history"
            description="Measured client-side across checks performed in this session"
          />
          <HealthLatencyChart samples={history} />
        </Panel>

        <Panel>
          <PanelHeader
            title="Background worker processes"
            description="Readiness checks do not confirm whether background workers are alive."
          />
          <div className="divide-y divide-[var(--border-subtle)]">
            {WORKERS.map((worker) => (
              <div
                key={worker.name}
                className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)]">{worker.name}</p>
                  <p className="text-xs text-[var(--text-secondary)]">{worker.description}</p>
                  <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                    {worker.script}
                  </p>
                </div>
                <div className="shrink-0">
                  <HealthStatusText state="unknown" />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
}
