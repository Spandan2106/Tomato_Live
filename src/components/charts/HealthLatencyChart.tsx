import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import type { HealthCheckSample } from "../../types/health";
import { EmptyState } from "../ui/Feedback";
import { Activity } from "lucide-react";

export function HealthLatencyChart({ samples }: { samples: HealthCheckSample[] }) {
  if (samples.length < 2) {
    return (
      <EmptyState
        icon={<Activity className="h-5 w-5" />}
        title="Waiting for check samples"
        description="Run at least two health checks (or enable auto-refresh) to plot real API, database, and readiness response times observed during this session."
        className="py-10"
      />
    );
  }

  return (
    <div className="h-64 w-full px-2 pb-3 pt-4">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={samples} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            stroke="var(--border-subtle)"
          />
          <YAxis
            unit="ms"
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            stroke="var(--border-subtle)"
            width={48}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              borderRadius: "8px",
              fontSize: "12px",
              color: "var(--text-primary)"
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Line
            type="monotone"
            dataKey="apiMs"
            name="API (/health)"
            stroke="var(--accent)"
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="dbMs"
            name="PostgreSQL (/health/db)"
            stroke="var(--status-info)"
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="readyMs"
            name="Readiness (/health/ready)"
            stroke="var(--status-success)"
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
