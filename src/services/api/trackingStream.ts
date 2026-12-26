import { buildApiUrl } from "./client";
import { getStoredToken } from "../../utils/storage";
import type { StreamConnectionState, TrackingSnapshot } from "../../types/orders";

export interface TrackingStreamCallbacks {
  onStateChange: (state: StreamConnectionState, detail?: string) => void;
  onSnapshot: (snapshot: TrackingSnapshot, eventType: "snapshot" | "tracking") => void;
  onComplete: (reason?: string) => void;
  onHeartbeat?: () => void;
  onUnauthorized?: (rejectedToken?: string) => void;
}

export interface TrackingStreamController {
  stop: () => void;
  reconnectNow: () => void;
}

interface ParsedFrame {
  event: string;
  data: string;
}

function parseSseBlock(block: string): ParsedFrame | null {
  const lines = block.split(/\r?\n/);
  let event = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith(":")) {
      return { event: "keepalive", data: line.slice(1).trim() };
    }
    const colonIdx = line.indexOf(":");
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    const valueRaw = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
    const value = valueRaw.startsWith(" ") ? valueRaw.slice(1) : valueRaw;

    if (field === "event") {
      event = value;
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join("\n") };
}

/**
 * Authenticated fetch-based SSE streaming client for GET /api/orders/:id/track.
 * Native EventSource cannot attach Authorization Bearer headers.
 */
export function startOrderTrackingStream(
  orderId: string,
  callbacks: TrackingStreamCallbacks
): TrackingStreamController {
  let stopped = false;
  let terminalReached = false;
  let attempt = 0;
  let abortController: AbortController | null = null;
  let reconnectTimer: number | null = null;
  let lastSnapshotDigest = "";

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = (detail: string) => {
    if (stopped || terminalReached) return;
    attempt += 1;
    const baseDelay = Math.min(30_000, 1000 * Math.pow(2, Math.min(attempt - 1, 5)));
    const jitter = Math.floor(Math.random() * 400);
    const delayMs = baseDelay + jitter;
    callbacks.onStateChange(
      "reconnecting",
      `${detail} Retrying in ${Math.ceil(delayMs / 1000)}s.`
    );
    clearReconnectTimer();
    reconnectTimer = window.setTimeout(() => {
      void connect();
    }, delayMs);
  };

  const connect = async () => {
    if (stopped || terminalReached) return;
    clearReconnectTimer();
    abortController?.abort();

    const token = getStoredToken();
    if (!token) {
      callbacks.onStateChange("unauthorized", "Authentication required to track this order.");
      callbacks.onUnauthorized?.();
      return;
    }

    abortController = new AbortController();
    callbacks.onStateChange(attempt === 0 ? "connecting" : "reconnecting");

    try {
      const response = await fetch(buildApiUrl(`/api/orders/${encodeURIComponent(orderId)}/track`), {
        method: "GET",
        headers: {
          Accept: "text/event-stream",
          Authorization: `Bearer ${token}`,
          "Cache-Control": "no-cache"
        },
        signal: abortController.signal
      });

      if (!response.ok) {
        if (response.status === 401) {
          callbacks.onStateChange("unauthorized", "Session expired. Please sign in again.");
          callbacks.onUnauthorized?.(token);
          stopped = true;
          return;
        }
        if (response.status === 403) {
          callbacks.onStateChange("forbidden", "Only customer accounts can track orders.");
          stopped = true;
          return;
        }
        if (response.status === 404) {
          callbacks.onStateChange("not_found", "Order not found or does not belong to your account.");
          stopped = true;
          return;
        }
        if (response.status === 429) {
          callbacks.onStateChange(
            "rate_limited",
            "Too many active tracking streams (limit: 5 per customer)."
          );
          scheduleReconnect("Tracking stream limit reached.");
          return;
        }
        callbacks.onStateChange("error", `Tracking stream error (HTTP ${response.status}).`);
        scheduleReconnect(`Connection failed (HTTP ${response.status}).`);
        return;
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream") || !response.body) {
        callbacks.onStateChange(
          "error",
          "Backend did not return an event stream. Verify VITE_API_BASE_URL."
        );
        stopped = true;
        return;
      }

      attempt = 0;
      callbacks.onStateChange("live");

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (!stopped) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        // Split SSE frames separated by blank lines (\n\n or \r\n\r\n)
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? "";

        for (const rawBlock of parts) {
          const trimmed = rawBlock.trim();
          if (!trimmed) continue;
          const frame = parseSseBlock(trimmed);
          if (!frame) continue;

          if (frame.event === "keepalive") {
            callbacks.onHeartbeat?.();
            continue;
          }

          if (frame.event === "snapshot" || frame.event === "tracking") {
            try {
              const snapshot = JSON.parse(frame.data) as TrackingSnapshot;
              const digest = JSON.stringify(snapshot);
              if (digest !== lastSnapshotDigest || frame.event === "snapshot") {
                lastSnapshotDigest = digest;
                callbacks.onSnapshot(snapshot, frame.event);
              }
            } catch {
              // Skip malformed frame without crashing stream
            }
            continue;
          }

          if (frame.event === "complete") {
            let reason: string | undefined;
            try {
              const payload = JSON.parse(frame.data) as { reason?: string };
              reason = payload.reason;
            } catch {
              reason = undefined;
            }

            if (reason === "stream_timeout") {
              // Backend closes streams after 30 minutes — seamlessly reconnect for fresh snapshot.
              scheduleReconnect("Stream reached its 30-minute limit.");
            } else {
              terminalReached = true;
              callbacks.onStateChange("completed", reason);
              callbacks.onComplete(reason);
            }
            return;
          }
        }
      }

      if (!stopped && !terminalReached) {
        scheduleReconnect("Live stream closed.");
      }
    } catch (error) {
      if (stopped || (error instanceof DOMException && error.name === "AbortError")) {
        return;
      }
      scheduleReconnect("Connection interrupted.");
    }
  };

  void connect();

  return {
    stop: () => {
      stopped = true;
      clearReconnectTimer();
      abortController?.abort();
    },
    reconnectNow: () => {
      if (stopped || terminalReached) return;
      attempt = 0;
      clearReconnectTimer();
      void connect();
    }
  };
}
