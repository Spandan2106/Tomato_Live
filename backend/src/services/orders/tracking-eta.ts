import { RIDER_LOCATION_FRESHNESS_SECONDS } from "../../constants/rider-location";

export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;
const MAX_LOCATION_AGE_MS = RIDER_LOCATION_FRESHNESS_SECONDS * 1000;
const MAX_FUTURE_SKEW_MS = 30 * 1000;

const validCoordinates = (point: Coordinates): boolean =>
  Number.isFinite(point.latitude) &&
  Number.isFinite(point.longitude) &&
  point.latitude >= -90 &&
  point.latitude <= 90 &&
  point.longitude >= -180 &&
  point.longitude <= 180;

export const calculateHaversineDistanceKm = (
  from: Coordinates,
  to: Coordinates
): number | null => {
  if (!validCoordinates(from) || !validCoordinates(to)) {
    return null;
  }

  const radians = (degrees: number): number => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const fromLatitude = radians(from.latitude);
  const toLatitude = radians(to.latitude);

  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) *
      Math.cos(toLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  const boundedHaversine = Math.min(1, Math.max(0, haversine));

  return 2 * EARTH_RADIUS_KM *
    Math.atan2(Math.sqrt(boundedHaversine), Math.sqrt(1 - boundedHaversine));
};

export const calculateApproximateEtaMinutes = (
  from: Coordinates,
  to: Coordinates,
  averageSpeedKmh: number
): number | null => {
  if (!Number.isFinite(averageSpeedKmh) || averageSpeedKmh <= 0) {
    throw new RangeError("Average speed must be a positive finite number");
  }

  const distanceKm = calculateHaversineDistanceKm(from, to);
  return distanceKm === null
    ? null
    : Math.ceil(distanceKm / averageSpeedKmh * 60);
};

export const isFreshLocation = (
  point: Coordinates,
  recordedAt: Date | string | null,
  now: Date = new Date()
): boolean => {
  if (!validCoordinates(point) || recordedAt === null) {
    return false;
  }

  const timestamp = recordedAt instanceof Date
    ? recordedAt.getTime()
    : Date.parse(recordedAt);
  if (!Number.isFinite(timestamp)) {
    return false;
  }

  const ageMs = now.getTime() - timestamp;
  return ageMs >= -MAX_FUTURE_SKEW_MS && ageMs <= MAX_LOCATION_AGE_MS;
};
