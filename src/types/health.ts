export interface HealthLivenessResponse {
  success: boolean;
  message: string;
  timestamp: string;
}

export interface HealthDbResponse {
  success: boolean;
  message: string;
  database?: string;
  databaseTime?: string;
}

export interface HealthReadyResponse {
  success: boolean;
  dependencies: {
    postgres: "ok" | "unavailable";
    redis: "ok" | "unavailable";
  };
}

export type ServiceHealthState = "healthy" | "degraded" | "unavailable" | "unknown";

export interface HealthCheckSample {
  id: string;
  checkedAt: string;
  label: string;
  apiMs: number | null;
  dbMs: number | null;
  readyMs: number | null;
  apiState: ServiceHealthState;
  dbState: ServiceHealthState;
  redisState: ServiceHealthState;
}
