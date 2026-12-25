import { MapPin, Navigation } from "lucide-react";
import { formatCoord, haversineDistanceKm } from "../../utils/format";
import type { TrackingRiderLocation } from "../../types/orders";

/**
 * Geometric coordinate plot showing only real backend coordinates.
 * Never fabricates rider positions, routes, or movement.
 */
export function TrackingCoordinateMap({
  destination,
  riderLocation,
  riderName,
  etaMinutes,
  averageSpeedKmh
}: {
  destination: { latitude: number; longitude: number } | null;
  riderLocation: TrackingRiderLocation | null;
  riderName: string | null;
  etaMinutes: number | null;
  averageSpeedKmh: number;
}) {
  if (!destination) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-6 text-center">
        <MapPin className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
          Destination coordinates unavailable
        </p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Order details are still loading or could not be retrieved.
        </p>
      </div>
    );
  }

  const hasRider = Boolean(riderLocation);
  const distanceKm = riderLocation
    ? haversineDistanceKm(
        riderLocation.latitude,
        riderLocation.longitude,
        destination.latitude,
        destination.longitude
      )
    : null;

  // Map real latitude/longitude onto a clean SVG frame with comfortable padding
  const width = 640;
  const height = 280;
  const padX = 88;
  const padY = 64;

  let destX = width / 2;
  let destY = height / 2;
  let riderX = 0;
  let riderY = 0;

  if (riderLocation) {
    const minLat = Math.min(destination.latitude, riderLocation.latitude);
    const maxLat = Math.max(destination.latitude, riderLocation.latitude);
    const minLng = Math.min(destination.longitude, riderLocation.longitude);
    const maxLng = Math.max(destination.longitude, riderLocation.longitude);
    const spanLat = Math.max(0.002, maxLat - minLat);
    const spanLng = Math.max(0.002, maxLng - minLng);

    const project = (lat: number, lng: number) => {
      const nx = (lng - minLng) / spanLng;
      const ny = (lat - minLat) / spanLat;
      return {
        x: padX + nx * (width - padX * 2),
        y: height - padY - ny * (height - padY * 2)
      };
    };

    const destPt = project(destination.latitude, destination.longitude);
    const riderPt = project(riderLocation.latitude, riderLocation.longitude);
    destX = destPt.x;
    destY = destPt.y;
    riderX = riderPt.x;
    riderY = riderPt.y;
  }

  const midX = (destX + riderX) / 2;
  const midY = (destY + riderY) / 2;

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40">
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-64 w-full sm:h-72"
          role="img"
          aria-label={
            hasRider
              ? `Coordinate plot between rider and destination, straight-line distance ${distanceKm?.toFixed(2)} kilometers`
              : "Destination coordinate plot. Rider location is currently unavailable."
          }
        >
          <defs>
            <pattern id="tl-grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path
                d="M 32 0 L 0 0 0 32"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.08"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width={width} height={height} fill="url(#tl-grid)" className="text-[var(--text-primary)]" />

          {hasRider ? (
            <>
              <line
                x1={riderX}
                y1={riderY}
                x2={destX}
                y2={destY}
                stroke="var(--accent)"
                strokeWidth="2"
                strokeDasharray="6 6"
                strokeOpacity="0.75"
              />
              {distanceKm !== null ? (
                <g transform={`translate(${midX}, ${midY - 12})`}>
                  <rect
                    x="-48"
                    y="-12"
                    width="96"
                    height="22"
                    rx="6"
                    fill="var(--bg-surface)"
                    stroke="var(--border-subtle)"
                  />
                  <text
                    textAnchor="middle"
                    y="3"
                    fontSize="11"
                    fontFamily="IBM Plex Mono, monospace"
                    fill="var(--text-primary)"
                  >
                    {distanceKm.toFixed(2)} km
                  </text>
                </g>
              ) : null}
            </>
          ) : null}

          {/* Destination marker */}
          <g transform={`translate(${destX}, ${destY})`}>
            <circle r="14" fill="var(--accent)" fillOpacity="0.14" />
            <circle r="6" fill="var(--accent)" stroke="var(--bg-surface)" strokeWidth="2" />
            <text
              y="26"
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill="var(--text-primary)"
            >
              Drop-off
            </text>
          </g>

          {/* Rider marker — only rendered when real fresh coords exist */}
          {hasRider ? (
            <g transform={`translate(${riderX}, ${riderY})`}>
              <circle r="14" fill="var(--status-info)" fillOpacity="0.16" />
              <circle r="6" fill="var(--status-info)" stroke="var(--bg-surface)" strokeWidth="2" />
              <text
                y="-16"
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill="var(--text-primary)"
              >
                {riderName || "Rider"}
              </text>
            </g>
          ) : null}
        </svg>

        {!hasRider ? (
          <div className="absolute inset-x-4 bottom-4 flex items-center justify-center">
            <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3.5 py-2 text-xs text-[var(--text-secondary)] shadow-xs">
              <Navigation className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <span>Rider location is temporarily unavailable. Showing drop-off coordinates only.</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
        <span className="font-mono tabular-nums">
          Drop-off: {formatCoord(destination.latitude, 5)}, {formatCoord(destination.longitude, 5)}
        </span>
        {riderLocation ? (
          <span className="font-mono tabular-nums">
            Rider: {formatCoord(riderLocation.latitude, 5)}, {formatCoord(riderLocation.longitude, 5)}
            {etaMinutes !== null ? ` · ~${etaMinutes} min (${averageSpeedKmh} km/h straight-line)` : ""}
          </span>
        ) : (
          <span>Straight-line schematic (not road routing)</span>
        )}
      </div>
    </div>
  );
}
