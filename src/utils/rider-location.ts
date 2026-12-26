export const RIDER_LOCATION_FRESHNESS_MS = 60_000;

const MAX_FUTURE_SKEW_MS = 30_000;

export const isRiderLocationFresh = (
  recordedAt: string | null,
  nowMs: number = Date.now()
): boolean => {
  if (recordedAt === null) {
    return false;
  }

  const timestamp = Date.parse(recordedAt);
  if (!Number.isFinite(timestamp)) {
    return false;
  }

  const ageMs = nowMs - timestamp;
  return ageMs >= -MAX_FUTURE_SKEW_MS &&
    ageMs <= RIDER_LOCATION_FRESHNESS_MS;
};
