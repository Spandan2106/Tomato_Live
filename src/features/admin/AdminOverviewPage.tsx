import { Link } from "react-router-dom";
import { ArrowRight, RefreshCw, Server, Terminal } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell";
import { Panel, PanelHeader } from "../../components/ui/Panel";
import { Button } from "../../components/ui/Button";
import { HealthStatusText, InlineAlert } from "../../components/ui/Feedback";
import { HealthLatencyChart } from "../../components/charts/HealthLatencyChart";
import { useHealthMonitor } from "../../hooks/useHealthMonitor";
import { formatRelativeTime } from "../../utils/format";

export function AdminOverviewPage() {
  const { snapshot, history, isChecking, runCheck } = useHealthMonitor();

  return (
    <AppShell
      title="Operations overview"
      breadcrumb="Admin workspace / Operations"
      headerActions={
        <Button
          variant="secondary"
          size="sm"
          loading={isChecking}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void runCheck()}
        >
          Run health check
        </Button>
      }
    >
      <div className="space-y-6">
        {snapshot.errorSummary ? (
          <InlineAlert
            kind="error"
            title="Health check reported errors"
            message={snapshot.errorSummary}
          />
        ) : null}

        {/* Real infrastructure health strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Panel className="p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">API process (/health)</p>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <HealthStatusText state={snapshot.apiState} />
              <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {snapshot.apiLatencyMs !== null ? `${snapshot.apiLatencyMs} ms` : "—"}
              </span>
            </div>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Last checked {formatRelativeTime(snapshot.lastCheckedAt)}
            </p>
          </Panel>

          <Panel className="p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">PostgreSQL (/health/db)</p>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <HealthStatusText state={snapshot.dbState} />
              <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {snapshot.dbLatencyMs !== null ? `${snapshot.dbLatencyMs} ms` : "—"}
              </span>
            </div>
            <p className="mt-2 text-xs text-[var(--text-muted)] truncate">
              {snapshot.dbName ? `Database: ${snapshot.dbName}` : snapshot.dbMessage}
            </p>
          </Panel>

          <Panel className="p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Redis (/health/ready)</p>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <HealthStatusText state={snapshot.redisState} />
              <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {snapshot.readyLatencyMs !== null ? `${snapshot.readyLatencyMs} ms` : "—"}
              </span>
            </div>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Checked via readiness endpoint
            </p>
          </Panel>

          <Panel className="p-5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Background workers</p>
            <div className="mt-2.5">
              <HealthStatusText state="unknown" />
            </div>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Not reported by /health/ready
            </p>
          </Panel>
        </div>

        {/* Real latency chart */}
        <Panel>
          <PanelHeader
            title="Live check response times"
            description="Plots only real latency measurements collected during this browser session"
            actions={
              <Link to="/admin/health">
                <Button variant="ghost" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                  Detailed health
                </Button>
              </Link>
            }
          />
          <HealthLatencyChart samples={history} />
        </Panel>

        {/* Honest backend capability matrix */}
        <Panel>
          <PanelHeader
            title="Backend capability availability"
            description="Accurate status of administrative operations in the current Tomato Live API"
          />
          <div className="divide-y divide-[var(--border-subtle)]">
            <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <Server className="mt-0.5 h-4 w-4 text-[var(--status-success)] shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    API, PostgreSQL, and Redis health checks
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Live via GET /health, GET /health/db, and GET /health/ready.
                  </p>
                </div>
              </div>
              <Link to="/admin/health" className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap">
                Open health monitor
              </Link>
            </div>

            <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <Terminal className="mt-0.5 h-4 w-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Order listing, rider approval, and fleet KPIs
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    No admin REST endpoints exist in this backend version. No synthetic numbers are
                    shown. Rider/admin accounts are provisioned via{" "}
                    Real order and rider records are available to authenticated administrators.
                    Rider creation remains provisioned securely via{" "}
                    <code className="font-mono text-[11px]">npm run provision:user</code>.
                  </p>
                </div>
              </div>
              <Link to="/admin/orders" className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap">
                Open operations
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    </AppShell>
  );
}
