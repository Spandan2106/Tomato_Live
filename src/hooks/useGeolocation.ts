import { useCallback, useEffect, useRef, useState } from "react";

export type GeoPermissionState = "prompt" | "granted" | "denied" | "unsupported";

export interface GeoReading {
  latitude: number;
  longitude: number;
  accuracy: number;
  recordedAt: string;
}

interface UseGeolocationOptions {
  minIntervalMs?: number;
  onReading?: (reading: GeoReading) => void;
}

export function useGeolocation(options: UseGeolocationOptions = {}) {
  const { minIntervalMs = 15_000, onReading } = options;
  const supported = typeof navigator !== "undefined" && "geolocation" in navigator;
  const [permission, setPermission] = useState<GeoPermissionState>(
    supported ? "prompt" : "unsupported"
  );
  const [isWatching, setIsWatching] = useState(false);
  const [latestReading, setLatestReading] = useState<GeoReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastEmitRef = useRef<number>(0);
  const onReadingRef = useRef(onReading);

  useEffect(() => {
    onReadingRef.current = onReading;
  }, [onReading]);

  useEffect(() => {
    if (!supported || !navigator.permissions?.query) return;
    let active = true;
    navigator.permissions
      .query({ name: "geolocation" as PermissionName })
      .then((status) => {
        if (!active) return;
        setPermission(status.state as GeoPermissionState);
        status.onchange = () => {
          if (active) setPermission(status.state as GeoPermissionState);
        };
      })
      .catch(() => {
        // Permissions API may be unavailable in some browsers
      });
    return () => {
      active = false;
    };
  }, [supported]);

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && supported) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsWatching(false);
  }, [supported]);

  useEffect(() => {
    return () => stopWatching();
  }, [stopWatching]);

  const handleError = useCallback((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setPermission("denied");
      setError("Location permission was denied. Enable location access in browser settings.");
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      setError("Location signal is temporarily unavailable.");
    } else if (err.code === err.TIMEOUT) {
      setError("Location request timed out. Please try again.");
    } else {
      setError("Unable to read device location.");
    }
  }, []);

  const toReading = (position: GeolocationPosition): GeoReading => {
    // Clamp recordedAt so it never exceeds server clock allowance
    const ts = Math.min(position.timestamp || Date.now(), Date.now());
    return {
      latitude: Number(position.coords.latitude.toFixed(6)),
      longitude: Number(position.coords.longitude.toFixed(6)),
      accuracy: Math.round(position.coords.accuracy),
      recordedAt: new Date(ts).toISOString()
    };
  };

  const requestSingleReading = useCallback((): Promise<GeoReading> => {
    if (!supported) {
      const msg = "Geolocation is not supported in this browser.";
      setError(msg);
      return Promise.reject(new Error(msg));
    }

    setError(null);
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setPermission("granted");
          const reading = toReading(pos);
          setLatestReading(reading);
          lastEmitRef.current = Date.now();
          onReadingRef.current?.(reading);
          resolve(reading);
        },
        (err) => {
          handleError(err);
          reject(err);
        },
        {
          enableHighAccuracy: true,
          timeout: 12_000,
          maximumAge: 5_000
        }
      );
    });
  }, [handleError, supported]);

  const startWatching = useCallback(() => {
    if (!supported) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    if (watchIdRef.current !== null) return;
    setError(null);
    setIsWatching(true);
    lastEmitRef.current = 0;

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setPermission("granted");
        const now = Date.now();
        if (now - lastEmitRef.current < minIntervalMs) {
          return;
        }
        lastEmitRef.current = now;
        const reading = toReading(pos);
        setLatestReading(reading);
        onReadingRef.current?.(reading);
      },
      (err) => {
        handleError(err);
        if (err.code === err.PERMISSION_DENIED) {
          stopWatching();
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15_000,
        maximumAge: 5_000
      }
    );
  }, [handleError, minIntervalMs, stopWatching, supported]);

  return {
    supported,
    permission,
    isWatching,
    latestReading,
    error,
    requestSingleReading,
    startWatching,
    stopWatching
  };
}
