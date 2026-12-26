import type { Response } from "express";
import {
  getTrackingOrders,
  TrackingOrderRequest,
  TrackingOrderRow
} from "../../repositories/orders/order-tracking.repository";
import {
  calculateApproximateEtaMinutes,
  Coordinates,
  isFreshLocation
} from "./tracking-eta";

const DEFAULT_AVERAGE_SPEED_KMH = 25;
const configuredSpeed = process.env.TRACKING_AVERAGE_SPEED_KMH;
const averageSpeedKmh = configuredSpeed === undefined
  ? DEFAULT_AVERAGE_SPEED_KMH
  : Number(configuredSpeed);

if (!Number.isFinite(averageSpeedKmh) || averageSpeedKmh <= 0) {
  throw new Error("TRACKING_AVERAGE_SPEED_KMH must be a positive finite number");
}

const POLL_INTERVAL_MS = 2500;
const HEARTBEAT_INTERVAL_MS = 15000;
const MAX_STREAM_DURATION_MS = 30 * 60 * 1000;
const MAX_SUBSCRIBERS = 100;
const MAX_SUBSCRIBERS_PER_CUSTOMER = 5;

const TERMINAL_ORDER_STATUSES = new Set(["DELIVERED", "CANCELLED"]);

export interface TrackingSnapshot {
  orderId: string;
  status: string;
  assignedRider: {
    id: string;
    name: string | null;
    availabilityStatus: string | null;
    location: {
      latitude: number;
      longitude: number;
      recordedAt: string;
    } | null;
  } | null;
  etaMinutes: number | null;
  etaMethod: "straight_line_approximate";
  averageSpeedKmh: number;
}

interface TrackingSubscriber {
  customerId: string;
  orderId: string;
  response: Response;
  lastSnapshot: string;
  heartbeat?: NodeJS.Timeout;
  maxDuration?: NodeJS.Timeout;
  blocked: boolean;
  pendingData?: string;
  terminalData?: string;
  terminalQueued: boolean;
  closed: boolean;
  onClose: () => void;
  onError: () => void;
  onDrain: () => void;
}

export const buildTrackingSnapshot = (
  row: TrackingOrderRow,
  now: Date = new Date()
): TrackingSnapshot => {
  const destination: Coordinates = {
    latitude: Number(row.delivery_latitude),
    longitude: Number(row.delivery_longitude)
  };

  if (!row.rider_id) {
    return {
      orderId: row.order_id,
      status: row.order_status,
      assignedRider: null,
      etaMinutes: null,
      etaMethod: "straight_line_approximate",
      averageSpeedKmh
    };
  }

  const hasCoordinates =
    row.latest_latitude !== null && row.latest_longitude !== null;
  const point: Coordinates = hasCoordinates
    ? {
        latitude: Number(row.latest_latitude),
        longitude: Number(row.latest_longitude)
      }
    : { latitude: Number.NaN, longitude: Number.NaN };
  const recordedAt = row.last_location_at;
  const locationIsFresh =
    recordedAt !== null && isFreshLocation(point, recordedAt, now);
  const location = locationIsFresh && recordedAt !== null
    ? {
        latitude: point.latitude,
        longitude: point.longitude,
        recordedAt: new Date(recordedAt).toISOString()
      }
    : null;

  return {
    orderId: row.order_id,
    status: row.order_status,
    assignedRider: {
      id: row.rider_id,
      name: row.rider_name,
      availabilityStatus:
        row.rider_availability === "AVAILABLE" && !locationIsFresh
          ? "OFFLINE (stale location)"
          : row.rider_availability,
      location
    },
    etaMinutes: location
      ? calculateApproximateEtaMinutes(point, destination, averageSpeedKmh)
      : null,
    etaMethod: "straight_line_approximate",
    averageSpeedKmh
  };
};

const isTerminal = (status: string): boolean =>
  TERMINAL_ORDER_STATUSES.has(status);

const frame = (event: string, data: unknown): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export class OrderTrackingStreamManager {
  private readonly subscribers = new Map<number, TrackingSubscriber>();
  private nextSubscriberId = 1;
  private pollTimer: NodeJS.Timeout | undefined;
  private pollInProgress = false;

  constructor(
    private readonly loadRows: (
      requests: TrackingOrderRequest[]
    ) => Promise<TrackingOrderRow[]> = getTrackingOrders
  ) {}

  get subscriberCount(): number {
    return this.subscribers.size;
  }

  canSubscribe(customerId: string): boolean {
    if (this.subscribers.size >= MAX_SUBSCRIBERS) {
      return false;
    }

    let customerSubscriptions = 0;
    for (const subscriber of this.subscribers.values()) {
      if (subscriber.customerId === customerId) {
        customerSubscriptions++;
      }
    }

    return customerSubscriptions < MAX_SUBSCRIBERS_PER_CUSTOMER;
  }

  subscribe(
    customerId: string,
    snapshot: TrackingSnapshot,
    response: Response
  ): boolean {
    if (
      !this.canSubscribe(customerId) ||
      response.destroyed ||
      response.writableEnded
    ) {
      return false;
    }

    if (isTerminal(snapshot.status)) {
      const finishInitialTerminal = () => {
        if (!response.destroyed && !response.writableEnded) {
          response.end();
        }
      };
      const onInitialSnapshotDrain = () => {
        if (!response.write(frame("complete", { orderId: snapshot.orderId }))) {
          response.once("drain", finishInitialTerminal);
        } else {
          finishInitialTerminal();
        }
      };

      if (!response.write(frame("snapshot", snapshot))) {
        response.once("drain", onInitialSnapshotDrain);
        response.once("close", () => {
          response.removeListener("drain", onInitialSnapshotDrain);
          response.removeListener("drain", finishInitialTerminal);
        });
        return true;
      }

      if (!response.write(frame("complete", { orderId: snapshot.orderId }))) {
        response.once("drain", finishInitialTerminal);
        response.once("close", () => {
          response.removeListener("drain", finishInitialTerminal);
        });
      } else {
        finishInitialTerminal();
      }
      return true;
    }

    const subscriber: TrackingSubscriber = {
      customerId,
      orderId: snapshot.orderId,
      response,
      lastSnapshot: JSON.stringify(snapshot),
      blocked: false,
      terminalQueued: false,
      closed: false,
      onClose: () => {},
      onError: () => {},
      onDrain: () => {}
    };

    subscriber.onClose = () => this.removeSubscriber(subscriber);
    subscriber.onError = () => this.removeSubscriber(subscriber);
    subscriber.onDrain = () => this.flushPending(subscriber);
    response.once("close", subscriber.onClose);
    response.once("error", subscriber.onError);
    this.subscribers.set(this.nextSubscriberId++, subscriber);
    this.write(subscriber, frame("snapshot", snapshot));
    subscriber.heartbeat = setInterval(() => {
      this.write(subscriber, ": keepalive\n\n");
    }, HEARTBEAT_INTERVAL_MS);
    subscriber.maxDuration = setTimeout(() => {
      this.finishSubscriber(subscriber, "stream_timeout");
    }, MAX_STREAM_DURATION_MS);

    this.startPolling();
    return true;
  }

  private startPolling(): void {
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.pollSubscribers();
      }, POLL_INTERVAL_MS);
    }
  }

  private async pollSubscribers(): Promise<void> {
    if (this.pollInProgress || this.subscribers.size === 0) {
      return;
    }

    this.pollInProgress = true;
    try {
      const requestsByOrder = new Map<string, TrackingOrderRequest>();
      for (const subscriber of this.subscribers.values()) {
        requestsByOrder.set(
          `${subscriber.orderId}:${subscriber.customerId}`,
          { orderId: subscriber.orderId, customerId: subscriber.customerId }
        );
      }

      const requests = [...requestsByOrder.values()];
      const rows = await this.loadRows(requests);
      const customerByOrder = new Map(
        requests.map(request => [request.orderId, request.customerId])
      );
      const snapshots = new Map<string, TrackingSnapshot>();
      for (const row of rows) {
        const customerId = customerByOrder.get(row.order_id);
        if (customerId) {
          snapshots.set(
            `${row.order_id}:${customerId}`,
            buildTrackingSnapshot(row)
          );
        }
      }

      for (const subscriber of [...this.subscribers.values()]) {
        const key = `${subscriber.orderId}:${subscriber.customerId}`;
        const next = snapshots.get(key);
        if (!next) {
          this.finishSubscriber(subscriber, "order_unavailable");
          continue;
        }

        const serialized = JSON.stringify(next);
        if (serialized !== subscriber.lastSnapshot) {
          subscriber.lastSnapshot = serialized;
          this.write(subscriber, frame("tracking", next));
        }

        if (isTerminal(next.status)) {
          this.finishSubscriber(subscriber);
        }
      }
    } catch (error) {
      console.error("Order tracking poll failed:", error);
    } finally {
      this.pollInProgress = false;
    }
  }

  private finishSubscriber(
    subscriber: TrackingSubscriber,
    reason?: string
  ): void {
    if (subscriber.closed) {
      return;
    }

    const data = reason
      ? { orderId: subscriber.orderId, reason }
      : { orderId: subscriber.orderId };
    if (subscriber.terminalQueued) {
      return;
    }

    const terminalData = frame("complete", data);
    subscriber.terminalQueued = true;
    subscriber.terminalData = terminalData;

    if (subscriber.blocked) {
      subscriber.pendingData = terminalData;
      return;
    }

    if (!this.writeTerminal(subscriber, terminalData)) {
      return;
    }
  }

  private writeTerminal(
    subscriber: TrackingSubscriber,
    terminalData: string
  ): boolean {
    if (
      subscriber.closed ||
      subscriber.response.destroyed ||
      subscriber.response.writableEnded
    ) {
      this.removeSubscriber(subscriber);
      return false;
    }

    try {
      if (!subscriber.response.write(terminalData)) {
        subscriber.blocked = true;
        subscriber.pendingData = terminalData;
        subscriber.response.once("drain", subscriber.onDrain);
        return false;
      }
    } catch (error) {
      console.error("Order tracking stream terminal write failed:", error);
      this.removeSubscriber(subscriber);
      if (!subscriber.response.destroyed) {
        subscriber.response.destroy();
      }
      return false;
    }

    this.removeSubscriber(subscriber);
    if (!subscriber.response.destroyed && !subscriber.response.writableEnded) {
      subscriber.response.end();
    }
    return true;
  }

  private write(subscriber: TrackingSubscriber, data: string): void {
    if (
      subscriber.closed ||
      subscriber.response.destroyed ||
      subscriber.response.writableEnded
    ) {
      this.removeSubscriber(subscriber);
      return;
    }

    if (subscriber.blocked) {
      if (!data.startsWith(": keepalive")) {
        subscriber.pendingData = data;
      }
      return;
    }

    try {
      if (!subscriber.response.write(data)) {
        subscriber.blocked = true;
        subscriber.response.once("drain", subscriber.onDrain);
      }
    } catch (error) {
      console.error("Order tracking stream write failed:", error);
      this.removeSubscriber(subscriber);
      if (!subscriber.response.destroyed) {
        subscriber.response.destroy();
      }
    }
  }

  private flushPending(subscriber: TrackingSubscriber): void {
    if (subscriber.closed) {
      return;
    }

    subscriber.blocked = false;
    const pendingData = subscriber.pendingData;
    subscriber.pendingData = undefined;
    subscriber.response.removeListener("drain", subscriber.onDrain);
    if (subscriber.terminalQueued && pendingData) {
      subscriber.terminalData = pendingData;
      this.writeTerminal(subscriber, pendingData);
      return;
    }
    if (pendingData) {
      this.write(subscriber, pendingData);
    }
  }

  private removeSubscriber(subscriber: TrackingSubscriber): void {
    if (subscriber.closed) {
      return;
    }

    subscriber.closed = true;
    if (subscriber.heartbeat) {
      clearInterval(subscriber.heartbeat);
    }
    if (subscriber.maxDuration) {
      clearTimeout(subscriber.maxDuration);
    }
    subscriber.response.removeListener("close", subscriber.onClose);
    subscriber.response.removeListener("error", subscriber.onError);
    subscriber.response.removeListener("drain", subscriber.onDrain);
    subscriber.pendingData = undefined;

    for (const [id, current] of this.subscribers) {
      if (current === subscriber) {
        this.subscribers.delete(id);
        break;
      }
    }

    if (this.subscribers.size === 0 && this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }
}

export const orderTrackingStreamManager = new OrderTrackingStreamManager();
