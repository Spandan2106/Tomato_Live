import { useCallback, useEffect, useRef, useState } from "react";
import { getHealthApi, getHealthDbApi, getHealthReadyApi } from "../services/api/endpoints";
import { formatClockTime } from "../utils/format";
import type {
  HealthCheckSample,
  HealthDbResponse,
  HealthLivenessResponse,
  HealthReadyResponse,
  ServiceHealthState
} from "../types/health";

export interface HealthSnapshot {
  apiState: ServiceHealthState;
  apiMessage: string;
  apiTimestamp: string | null;
  apiLatencyMs: number | null;
  dbState: ServiceHealthState;
  dbMessage: string;
  dbName: string | null;
  dbTime: string | null;
  dbLatencyMs: number | null;
  readyState: ServiceHealthState;
  redisState: ServiceHealthState;
  readyLatencyMs: number | null;
  lastCheckedAt: string | null;
  errorSummary: string | null;
}

const INITIAL_SNAPSHOT: HealthSnapshot = {
  apiState: "unknown",
  apiMessage: "Not checked yet",
  apiTimestamp: null,
  apiLatencyMs: null,
  dbState: "unknown",
  dbMessage: "Not checked yet",
  dbName: null,
  dbTime: null,
  dbLatencyMs: null,
  readyState: "unknown",
  redisState: "unknown",
  readyLatencyMs: null,
  lastCheckedAt: null,
  errorSummary: null
};

async function timed<T>(fn: () => Promise<T>): Promise<{
  ok: boolean;
  ms: number;
  data?: T;
  error?: string;
}> {
  const start = performance.now();
  try {
    const data = await fn();
    return { ok: true, ms: Math.round(performance.now() - start), data };
  } catch (error) {
    return {
      ok: false,
      ms: Math.round(performance.now() - start),
      error: error instanceof Error ? error.message : "Request failed"
    };
  }
}

export function useHealthMonitor(autoIntervalMs = 30_000) {
  const [snapshot, setSnapshot] = useState<HealthSnapshot>(INITIAL_SNAPSHOT);
  const [history, setHistory] = useState<HealthCheckSample[]>([]);
  const [isChecking, setIsChecking] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const inFlightRef = useRef(false);

  const runCheck = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsChecking(true);

    const [apiRes, dbRes, readyRes] = await Promise.all([
      timed<HealthLivenessResponse>(() => getHealthApi()),
      timed<HealthDbResponse>(() => getHealthDbApi()),
      timed<HealthReadyResponse>(() => getHealthReadyApi())
    ]);

    const nowIso = new Date().toISOString();

    const apiState: ServiceHealthState = apiRes.ok && apiRes.data?.success
      ? "healthy"
      : apiRes.ok
        ? "degraded"
        : "unavailable";

    const dbState: ServiceHealthState = dbRes.ok && dbRes.data?.success
      ? "healthy"
      : readyRes.data?.dependencies?.postgres === "ok"
        ? "degraded"
        : "unavailable";

    let redisState: ServiceHealthState = "unknown";
    if (readyRes.ok && readyRes.data?.dependencies?.redis === "ok") {
      redisState = "healthy";
    } else if (readyRes.data?.dependencies?.redis === "unavailable") {
      redisState = "unavailable";
    } else if (!readyRes.ok) {
      redisState = "unavailable";
    }

    const readyState: ServiceHealthState =
      readyRes.ok && readyRes.data?.success
        ? "healthy"
        : readyRes.data?.dependencies?.postgres === "ok" ||
            readyRes.data?.dependencies?.redis === "ok"
          ? "degraded"
          : "unavailable";

    const errors: string[] = [];
    if (!apiRes.ok && apiRes.error) errors.push(`API: ${apiRes.error}`);
    if (!dbRes.ok && dbRes.error) errors.push(`PostgreSQL: ${dbRes.error}`);
    if (!readyRes.ok && readyRes.error) errors.push(`Readiness: ${readyRes.error}`);

    setSnapshot({
      apiState,
      apiMessage: apiRes.ok
        ? apiRes.data?.message ?? "API responding"
        : apiRes.error ?? "API unreachable",
      apiTimestamp: apiRes.data?.timestamp ?? null,
      apiLatencyMs: apiRes.ms,
      dbState,
      dbMessage: dbRes.ok
        ? dbRes.data?.message ?? "Connected"
        : dbRes.error ?? "PostgreSQL check failed",
      dbName: dbRes.data?.database ?? null,
      dbTime: dbRes.data?.databaseTime ?? null,
      dbLatencyMs: dbRes.ms,
      readyState,
      redisState,
      readyLatencyMs: readyRes.ms,
      lastCheckedAt: nowIso,
      errorSummary: errors.length > 0 ? errors[0] : null
    });

    const sample: HealthCheckSample = {
      id: `${Date.now()}`,
      checkedAt: nowIso,
      label: formatClockTime(nowIso),
      apiMs: apiRes.ok ? apiRes.ms : null,
      dbMs: dbRes.ok ? dbRes.ms : null,
      readyMs: readyRes.ok ? readyRes.ms : null,
      apiState,
      dbState,
      redisState
    };

    setHistory((prev) => [...prev.slice(-19), sample]);
    setIsChecking(false);
    inFlightRef.current = false;
  }, []);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void runCheck();
    }, autoIntervalMs);
    return () => window.clearInterval(timer);
  }, [autoRefresh, autoIntervalMs, runCheck]);

  return {
    snapshot,
    history,
    isChecking,
    autoRefresh,
    setAutoRefresh,
    runCheck
  };
}
