const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateApproximateEtaMinutes,
  calculateHaversineDistanceKm,
  isFreshLocation
} = require("../src/services/orders/tracking-eta");
const {
  buildTrackingSnapshot,
  OrderTrackingStreamManager
} = require("../src/services/orders/order-tracking.service");

const row = overrides => ({
  order_id: "order-id",
  order_status: "READY_FOR_DISPATCH",
  delivery_latitude: 0,
  delivery_longitude: 1,
  rider_id: "rider-id",
  rider_name: "Test Rider",
  rider_availability: "AVAILABLE",
  latest_latitude: 0,
  latest_longitude: 0,
  last_location_at: new Date("2026-12-25T10:00:00.000Z"),
  ...overrides
});

class FakeResponse extends EventEmitter {
  chunks = [];
  destroyed = false;
  writableEnded = false;
  blockWrites = false;

  write(chunk) {
    this.chunks.push(chunk);
    return !this.blockWrites;
  }

  end() {
    this.writableEnded = true;
    this.emit("close");
  }
}

test("Haversine ETA uses distance and configured average speed", () => {
  const distance = calculateHaversineDistanceKm(
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 1 }
  );
  assert.ok(distance !== null && Math.abs(distance - 111.195) < 0.01);
  assert.equal(
    calculateApproximateEtaMinutes(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 1 },
      60
    ),
    112
  );
  assert.equal(
    calculateHaversineDistanceKm(
      { latitude: 91, longitude: 0 },
      { latitude: 0, longitude: 0 }
    ),
    null
  );
  assert.throws(
    () => calculateApproximateEtaMinutes(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 1 },
      0
    ),
    RangeError
  );
});

test("tracking snapshots omit ETA for missing or stale locations", () => {
  const now = new Date("2026-12-25T10:00:00.000Z");
  const stale = buildTrackingSnapshot(row({
    last_location_at: new Date("2026-12-25T09:58:59.000Z")
  }), now);
  assert.equal(stale.assignedRider.location, null);
  assert.equal(stale.etaMinutes, null);
  assert.equal(stale.assignedRider.availabilityStatus, "OFFLINE (stale location)");

  const fresh = buildTrackingSnapshot(row({
    last_location_at: new Date("2026-12-25T09:59:01.000Z")
  }), now);
  assert.notEqual(fresh.assignedRider.location, null);
  assert.notEqual(fresh.etaMinutes, null);

  const staleAt61Seconds = buildTrackingSnapshot(row({
    last_location_at: new Date("2026-12-25T09:58:59.000Z")
  }), now);
  assert.equal(staleAt61Seconds.assignedRider.location, null);
  assert.equal(staleAt61Seconds.etaMinutes, null);

  const missing = buildTrackingSnapshot(row({
    latest_latitude: null,
    latest_longitude: null
  }), now);
  assert.equal(missing.assignedRider.location, null);
  assert.equal(missing.etaMinutes, null);

  const unassigned = buildTrackingSnapshot(row({
    rider_id: null,
    rider_name: null,
    rider_availability: null,
    latest_latitude: null,
    latest_longitude: null,
    last_location_at: null
  }), now);
  assert.equal(unassigned.assignedRider, null);
  assert.equal(unassigned.etaMinutes, null);
});

test("location freshness accepts 59 seconds, rejects 61 seconds and excessive future timestamps", () => {
  const now = new Date("2026-12-25T10:00:00.000Z");
  const point = { latitude: 0, longitude: 0 };
  assert.equal(isFreshLocation(point, "not-a-date", now), false);
  assert.equal(isFreshLocation(point, "2026-12-25T09:59:01.000Z", now), true);
  assert.equal(isFreshLocation(point, "2026-12-25T09:59:00.000Z", now), true);
  assert.equal(isFreshLocation(point, "2026-12-25T09:58:59.000Z", now), false);
  assert.equal(isFreshLocation(point, "2026-12-25T10:00:30.001Z", now), false);
  assert.equal(isFreshLocation(point, "2026-12-25T10:00:30.000Z", now), true);
});

test("closing an SSE response removes its subscription and timers", () => {
  const manager = new OrderTrackingStreamManager(async () => []);
  const response = new FakeResponse();
  const snapshot = buildTrackingSnapshot(row(), new Date("2026-12-25T10:00:00.000Z"));

  assert.equal(manager.subscribe("customer-id", snapshot, response), true);
  assert.equal(manager.subscriberCount, 1);
  assert.match(response.chunks[0], /^event: snapshot\n/);

  response.emit("close");
  assert.equal(manager.subscriberCount, 0);
  assert.equal(response.listenerCount("drain"), 0);
});

test("tracking stream subscriptions are capped per customer", () => {
  const manager = new OrderTrackingStreamManager(async () => []);
  const responses = [];
  const snapshot = buildTrackingSnapshot(row());

  for (let index = 0; index < 5; index++) {
    const response = new FakeResponse();
    responses.push(response);
    assert.equal(manager.subscribe("customer-id", snapshot, response), true);
  }
  assert.equal(manager.canSubscribe("customer-id"), false);
  assert.equal(manager.canSubscribe("another-customer"), true);

  for (const response of responses) {
    response.emit("close");
  }
  assert.equal(manager.subscriberCount, 0);
});

test("terminal complete event is delivered after drain and before close", () => {
  const manager = new OrderTrackingStreamManager(async () => []);
  const response = new FakeResponse();
  response.blockWrites = true;
  const snapshot = buildTrackingSnapshot(row());

  assert.equal(manager.subscribe("customer-id", snapshot, response), true);
  assert.equal(manager.subscriberCount, 1);
  assert.equal(
    response.chunks.filter(chunk => chunk.startsWith("event: complete\n")).length,
    0
  );

  for (const subscriber of manager.subscribers.values()) {
    manager.finishSubscriber(subscriber);
  }

  assert.equal(manager.subscriberCount, 1);
  assert.equal(response.writableEnded, false);

  response.blockWrites = false;
  response.emit("drain");

  const completeEvents = response.chunks
    .filter(chunk => chunk.startsWith("event: complete\n"));
  assert.equal(completeEvents.length, 1);
  assert.equal(response.writableEnded, true);
  assert.equal(manager.subscriberCount, 0);
  assert.equal(response.listenerCount("drain"), 0);
});

test("disconnect while terminal completion waits for drain cleans all state", () => {
  const manager = new OrderTrackingStreamManager(async () => []);
  const response = new FakeResponse();
  response.blockWrites = true;
  const snapshot = buildTrackingSnapshot(row());

  assert.equal(manager.subscribe("customer-id", snapshot, response), true);
  for (const subscriber of manager.subscribers.values()) {
    manager.finishSubscriber(subscriber);
  }

  assert.equal(manager.subscriberCount, 1);
  response.emit("close");
  assert.equal(manager.subscriberCount, 0);
  assert.equal(response.listenerCount("drain"), 0);
  assert.equal(response.writableEnded, false);
});

test("one polling query batches subscribed orders and emits changed state", async () => {
  let resolveLoaded;
  const loaded = new Promise(resolve => { resolveLoaded = resolve; });
  let calls = 0;
  const manager = new OrderTrackingStreamManager(async requests => {
    calls++;
    resolveLoaded(requests);
    return requests.map(request => row({
      order_id: request.orderId,
      order_status: "ASSIGNED",
      latest_longitude: 0.5,
      last_location_at: new Date()
    }));
  });
  const first = new FakeResponse();
  const second = new FakeResponse();

  manager.subscribe(
    "customer-id",
    buildTrackingSnapshot(row({ order_id: "order-one" })),
    first
  );
  manager.subscribe(
    "customer-id",
    buildTrackingSnapshot(row({ order_id: "order-two" })),
    second
  );

  let timeout;
  try {
    const requests = await Promise.race([
      loaded,
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Tracking poll did not run")),
          4000
        );
      })
    ]);
    await new Promise(resolve => setTimeout(resolve, 25));

    assert.equal(calls, 1);
    assert.equal(requests.length, 2);
    assert.ok(first.chunks.some(chunk => chunk.startsWith("event: tracking\n")));
    assert.ok(second.chunks.some(chunk => chunk.startsWith("event: tracking\n")));
  } finally {
    clearTimeout(timeout);
    first.emit("close");
    second.emit("close");
  }
});

test("slow tracking consumers retain only the latest pending snapshot", async () => {
  let status = "READY_FOR_DISPATCH";
  const manager = new OrderTrackingStreamManager(async requests =>
    requests.map(request => row({
      order_id: request.orderId,
      order_status: status,
      last_location_at: new Date()
    }))
  );
  const response = new FakeResponse();
  response.blockWrites = true;
  const snapshot = buildTrackingSnapshot(row());

  assert.equal(manager.subscribe("customer-id", snapshot, response), true);
  assert.equal(response.listenerCount("drain"), 1);
  status = "ASSIGNED";
  await manager.pollSubscribers();
  status = "PICKED_UP";
  await manager.pollSubscribers();

  response.blockWrites = false;
  response.emit("drain");

  const trackingEvents = response.chunks
    .filter(chunk => chunk.startsWith("event: tracking\n"))
    .map(chunk => JSON.parse(chunk.split("\ndata: ")[1].trim()));
  assert.equal(trackingEvents.length, 1);
  assert.equal(trackingEvents[0].status, "PICKED_UP");
  response.emit("close");
  assert.equal(manager.subscriberCount, 0);
  assert.equal(response.listenerCount("drain"), 0);
});

test("terminal initial snapshots are sent and closed without subscribing", () => {
  const manager = new OrderTrackingStreamManager(async () => []);
  const response = new FakeResponse();
  const snapshot = buildTrackingSnapshot(row({ order_status: "DELIVERED" }));

  assert.equal(manager.subscribe("customer-id", snapshot, response), true);
  assert.equal(manager.subscriberCount, 0);
  assert.equal(response.writableEnded, true);
  assert.match(response.chunks[1], /^event: complete\n/);
});
