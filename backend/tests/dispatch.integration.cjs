const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");

test("dispatch lifecycle and concurrency in an isolated PostgreSQL schema", {
  skip: !process.env.TEST_DATABASE_URL && "Set TEST_DATABASE_URL to a disposable PostgreSQL database"
}, async () => {
  const url = process.env.TEST_DATABASE_URL;
  const schema = "dispatch_test_" + randomUUID().replaceAll("-", "");
  let isolatedUrl;
  try {
    isolatedUrl = new URL(url);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a PostgreSQL URL");
  }
  if (!["postgres:", "postgresql:"].includes(isolatedUrl.protocol)) {
    throw new Error("TEST_DATABASE_URL must be a PostgreSQL URL");
  }
  if (decodeURIComponent(isolatedUrl.pathname.replace(/^\/+/, "")) !== "tomato_live_test") {
    throw new Error("TEST_DATABASE_URL must point to tomato_live_test");
  }
  const options = `-c search_path=${schema},public`;
  isolatedUrl.searchParams.set("options", options);
  // Verify pg will send the intended startup options without connecting.
  const probe = new Client({ connectionString: isolatedUrl.toString() });
  assert.equal(probe.getStartupConf().options, options);
  const admin = new Pool({ connectionString: url });
  let client;
  let appPool;
  let schemaCreated = false;
  try {
    client = await admin.connect();
    const database = await client.query("SELECT current_database() AS name");
    assert.equal(database.rows[0].name, "tomato_live_test");
    await client.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await client.query(`SET search_path TO "${schema}", public`);
    const dir = path.join(__dirname, "../database/migrations");
    for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(path.join(dir, file), "utf8")
        .replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "");
      await client.query(sql);
    }
    // Reapplying the menu migration must not duplicate seeded items.
    await client.query(readFileSync(path.join(dir, "010_menu_pricing.sql"), "utf8"));
    process.env.DATABASE_URL = isolatedUrl.toString();
    appPool = require("../src/config/database").default;
    const { processDispatch } = require("../src/repositories/dispatch/dispatch.repository");
    const { acceptDispatchOffer } = require("../src/repositories/dispatch/offer-acceptance.repository");
    const { expireOffersAndScheduleRedispatch } = require("../src/repositories/dispatch/offer-expiration.repository");
    const { persistTerminalDispatchJobFailure } = require("../src/services/dispatch/dispatch-job-failure.service");
    const { createOrder } = require("../src/services/orders/order.service");
    const {
      claimPendingOutboxEvents,
      markOutboxEventPublished,
      scheduleOutboxRetry
    } = require("../src/repositories/dispatch/outbox.repository");
    const { DISPATCH_JOB_ATTEMPTS } = require("../src/queues/dispatch-name");
    const checkSchema = await appPool.query("SELECT current_schema() AS name");
    assert.equal(checkSchema.rows[0].name, schema);
    // Fail before application writes if any expected table would resolve to public.
    const tables = await appPool.query(
      "SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = $1", [schema]
    );
    const present = new Set(tables.rows.map(row => row.tablename));
    for (const name of ["users", "riders", "orders", "order_items", "assignments",
      "dispatch_attempts", "dispatch_offers", "dispatch_outbox", "dispatch_job_failures",
      "idempotency_keys", "menu_items", "payments", "payment_webhook_events"]) {
      assert.ok(present.has(name), `Missing isolated table: ${name}`);
    }
    const paymentRequiredDefault = await appPool.query(
      `SELECT column_default
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'orders'
         AND column_name = 'payment_required'`
    );
    assert.equal(paymentRequiredDefault.rows[0].column_default, "false");

    const user = async role => (await appPool.query(
      "INSERT INTO users(name,email,role) VALUES ('Test',$1,$2) RETURNING id",
      [randomUUID() + "@example.test", role]
    )).rows[0].id;
    const customer = await user("CUSTOMER");
    const rider = async (latitude, capacity, approved = true) => {
      const id = await user("RIDER");
      await appPool.query(`INSERT INTO riders(id, availability_status, max_capacity, approved,
        latest_latitude, latest_longitude, last_location_at)
        VALUES ($1,'AVAILABLE',$2,$3,$4,0,clock_timestamp())`,
        [id, capacity, approved, latitude]);
      return id;
    };
    const burger = (await appPool.query("SELECT id FROM menu_items WHERE name = 'Veg Burger'")).rows[0].id;
    const orderInput = {
      deliveryLatitude: 0,
      deliveryLongitude: 0,
      items: [{ menuItemId: burger, quantity: 1 }]
    };
    const order = async key => {
      const result = await createOrder(customer, key, orderInput);
      assert.equal(result.type, "CREATED");
      assert.equal(result.response.paymentStatus, "PENDING");
      assert.equal(result.response.data.paymentRequired, false);
      const storedOrder = await appPool.query(
        "SELECT payment_status, payment_required FROM orders WHERE id=$1",
        [result.response.data.id]
      );
      assert.equal(storedOrder.rows[0].payment_status, "PENDING");
      assert.equal(storedOrder.rows[0].payment_required, false);
      assert.equal(Number((await appPool.query(
        "SELECT count(*) FROM dispatch_outbox WHERE order_id=$1 AND event_type='ORDER_CREATED'",
        [result.response.data.id]
      )).rows[0].count), 1);
      return result.response.data.id;
    };
    const offers = async id => (await appPool.query(
      "SELECT id, rider_id, status FROM dispatch_offers WHERE order_id = $1 ORDER BY rider_id", [id]
    )).rows;
    const first = await rider(0, 5);
    const second = await rider(1, 5);
    const id = await order("first");
    const replay = await createOrder(customer, "first", orderInput);
    assert.equal(replay.type, "REPLAYED");
    assert.equal(replay.response.data.id, id);
    assert.equal(replay.response.data.totalAmount, 99);
    assert.equal(replay.response.data.items[0].unitPrice, 99);
    assert.equal(replay.response.data.items[0].lineTotal, 99);
    await appPool.query("UPDATE menu_items SET price = 101.25 WHERE id = $1", [burger]);
    const { getOrder } = require("../src/services/orders/order.service");
    const saved = await getOrder(id, customer);
    assert.equal(saved.totalAmount, 99);
    assert.equal(saved.items[0].unitPrice, 99);
    await appPool.query("UPDATE menu_items SET is_available = FALSE WHERE id = $1", [burger]);
    await assert.rejects(createOrder(customer, "unavailable", orderInput), /unavailable/);
    await appPool.query("UPDATE menu_items SET price = 99, is_available = TRUE WHERE id = $1", [burger]);
    assert.equal(Number((await appPool.query("SELECT count(*) FROM menu_items")).rows[0].count), 8);
    const conflict = await createOrder(customer, "first", {
      ...orderInput,
      items: [{ menuItemId: burger, quantity: 2 }]
    });
    assert.equal(conflict.type, "CONFLICT");
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM orders WHERE customer_id = $1", [customer]
    )).rows[0].count), 1);

    const firstOutboxId = (await appPool.query(
      "SELECT id FROM dispatch_outbox WHERE order_id = $1 AND event_type = 'ORDER_CREATED'",
      [id]
    )).rows[0].id;
    const claimedEvents = await claimPendingOutboxEvents(10);
    const claimedEvent = claimedEvents.find(event => event.id === firstOutboxId);
    assert.ok(claimedEvent);
    assert.equal(claimedEvent.attempts, 1);
    await scheduleOutboxRetry(firstOutboxId, 0, "test retry", 1);
    const retriedEvents = await claimPendingOutboxEvents(10);
    const retriedEvent = retriedEvents.find(event => event.id === firstOutboxId);
    assert.ok(retriedEvent);
    assert.equal(retriedEvent.attempts, 2);
    await markOutboxEventPublished(firstOutboxId, 2);
    assert.equal((await appPool.query(
      "SELECT status FROM dispatch_outbox WHERE id = $1", [firstOutboxId]
    )).rows[0].status, "PUBLISHED");

    const jobs = await Promise.all([
      processDispatch(id, "job-a", 1), processDispatch(id, "job-b", 1)
    ]);
    assert.equal(jobs.filter(j => j.result === "OFFERS_CREATED").length, 1);
    const pending = await offers(id);
    assert.equal(pending.length, 1);
    const { getPendingRiderOffers } = require(
      "../src/repositories/dispatch/rider-offer.repository"
    );
    assert.deepEqual(
      (await getPendingRiderOffers(pending[0].rider_id))
        .map(offer => offer.offer_id),
      [pending[0].id]
    );
    const accepted = await Promise.all([
      acceptDispatchOffer(pending[0].id, pending[0].rider_id),
      acceptDispatchOffer(pending[0].id, pending[0].rider_id)
    ]);
    assert.equal(accepted.filter(r => r === "ACCEPTED").length, 1);
    assert.deepEqual((await offers(id)).map(o => o.status), ["ACCEPTED"]);
    assert.equal((await appPool.query("SELECT status FROM orders WHERE id=$1", [id])).rows[0].status, "ASSIGNED");
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1 AND status='ACTIVE'", [id]
    )).rows[0].count), 1);
    const loads = await appPool.query("SELECT current_load FROM riders WHERE id = ANY($1::uuid[])", [[first, second]]);
    assert.equal(loads.rows.reduce((sum, r) => sum + Number(r.current_load), 0), 2);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const limited = await rider(0, 3);
    const a = await order("capacity-a");
    const b = await order("capacity-b");
    await Promise.all([processDispatch(a, "job-c", 1), processDispatch(b, "job-d", 1)]);
    const oa = (await offers(a))[0];
    const ob = (await offers(b))[0];
    const capacity = await Promise.all([
      acceptDispatchOffer(oa.id, limited), acceptDispatchOffer(ob.id, limited)
    ]);
    assert.equal(capacity.filter(r => r === "ACCEPTED").length, 1);
    assert.equal(capacity.filter(r => r === "INSUFFICIENT_CAPACITY").length, 1);
    assert.equal(Number((await appPool.query("SELECT current_load FROM riders WHERE id=$1", [limited])).rows[0].current_load), 2);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const expiring = await rider(0, 5);
    const c = await order("expiry");
    await processDispatch(c, "job-e", 1);
    await appPool.query(`UPDATE dispatch_offers SET created_at=clock_timestamp()-INTERVAL '2 minutes',
      expires_at=clock_timestamp()-INTERVAL '1 minute' WHERE order_id=$1`, [c]);
    assert.equal(await acceptDispatchOffer((await offers(c))[0].id, expiring), "OFFER_EXPIRED");
    await Promise.all([expireOffersAndScheduleRedispatch(), expireOffersAndScheduleRedispatch()]);
    assert.equal((await offers(c))[0].status, "EXPIRED");
    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    for (let i = 0; i < 6; i++) await processDispatch(c, "retry-" + i, 1);
    const rounds = await appPool.query(
      "SELECT count(*) FROM dispatch_outbox WHERE order_id=$1 AND event_type='ORDER_REDISPATCH'", [c]
    );
    assert.equal(Number(rounds.rows[0].count), 5);
    assert.equal((await appPool.query("SELECT status FROM orders WHERE id=$1", [c])).rows[0].status, "READY_FOR_DISPATCH");

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const terminalRider = await rider(0, 5);
    const terminalOrder = await order("terminal-failure");
    const outboxId = (await appPool.query(
      "SELECT id FROM dispatch_outbox WHERE order_id=$1 AND event_type='ORDER_CREATED'",
      [terminalOrder]
    )).rows[0].id;
    const terminalJobId = "outbox-" + outboxId;
    await processDispatch(terminalOrder, terminalJobId, 1);
    const terminalOffer = (await offers(terminalOrder))[0];
    assert.ok(terminalOffer);
    assert.equal(await acceptDispatchOffer(terminalOffer.id, terminalRider), "ACCEPTED");

    let failedJobRemoved = false;
    const failedJob = {
      id: terminalJobId,
      data: { outboxId, orderId: terminalOrder },
      attemptsMade: DISPATCH_JOB_ATTEMPTS,
      failedReason: "Terminal dispatch failure after configured retries",
      stacktrace: ["test failure stack"],
      remove: async () => { failedJobRemoved = true; }
    };
    await Promise.all([
      persistTerminalDispatchJobFailure(failedJob),
      persistTerminalDispatchJobFailure(failedJob)
    ]);

    const failure = {
      jobId: terminalJobId,
      outboxId,
      orderId: terminalOrder,
      attempts: DISPATCH_JOB_ATTEMPTS,
      reason: "Terminal dispatch failure after configured retries",
      stack: "test failure stack"
    };

    const terminalRecord = await appPool.query(
      `SELECT attempts, failure_reason, failure_stack, outbox_id, order_id, failed_at
       FROM dispatch_job_failures WHERE job_id=$1`,
      [terminalJobId]
    );
    assert.equal(terminalRecord.rowCount, 1);
    assert.equal(terminalRecord.rows[0].attempts, DISPATCH_JOB_ATTEMPTS);
    assert.equal(terminalRecord.rows[0].failure_reason, failure.reason);
    assert.equal(terminalRecord.rows[0].failure_stack, failure.stack);
    assert.equal(terminalRecord.rows[0].outbox_id, outboxId);
    assert.equal(terminalRecord.rows[0].order_id, terminalOrder);
    assert.ok(terminalRecord.rows[0].failed_at);
    assert.equal(failedJobRemoved, true);
    assert.equal((await appPool.query(
      "SELECT status FROM dispatch_outbox WHERE id=$1", [outboxId]
    )).rows[0].status, "FAILED");

    assert.equal(
      (await processDispatch(terminalOrder, terminalJobId, DISPATCH_JOB_ATTEMPTS)).result,
      "SKIPPED"
    );
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1 AND status='ACTIVE'",
      [terminalOrder]
    )).rows[0].count), 1);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const nearestRiders = [];
    for (let distance = 1; distance <= 7; distance++) {
      nearestRiders.push(await rider(distance, 5));
    }
    const nearestOrder = await order("nearest-five");
    await appPool.query(
      "UPDATE orders SET status = 'READY_FOR_DISPATCH' WHERE id = $1",
      [nearestOrder]
    );
    const nearestCandidates = await require(
      "../src/repositories/dispatch/rider-candidate.repository"
    ).findEligibleRiders(nearestOrder);
    assert.deepEqual(
      nearestCandidates.map(candidate => candidate.rider_id),
      nearestRiders.slice(0, 5)
    );
    await processDispatch(nearestOrder, "nearest-" + randomUUID(), 1);
    assert.deepEqual(
      (await offers(nearestOrder)).map(offer => offer.rider_id),
      [nearestRiders[0]]
    );
    assert.equal((await offers(nearestOrder)).length, 1);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const pendingApproval = await rider(0, 5, false);
    const noEligibleOrder = await order("unapproved-rider");
    const noEligibleResult = await processDispatch(
      noEligibleOrder,
      "unapproved-" + randomUUID(),
      1
    );
    assert.equal(noEligibleResult.result, "NO_RIDER");
    assert.deepEqual(await offers(noEligibleOrder), []);

    await appPool.query(
      "UPDATE riders SET approved=TRUE, availability_status='AVAILABLE' WHERE id=$1",
      [pendingApproval]
    );
    const revokedOrder = await order("approval-revoked");
    await processDispatch(revokedOrder, "approval-revoked-" + randomUUID(), 1);
    const revokedOffer = (await offers(revokedOrder))[0];
    assert.ok(revokedOffer);
    await appPool.query(
      "UPDATE riders SET approved=FALSE WHERE id=$1",
      [pendingApproval]
    );
    assert.equal(
      await acceptDispatchOffer(revokedOffer.id, pendingApproval),
      "RIDER_NOT_APPROVED"
    );
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1",
      [revokedOrder]
    )).rows[0].count), 0);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const recoveringRider = await rider(0, 5);
    await appPool.query(
      "UPDATE riders SET availability_status='OFFLINE' WHERE id=$1",
      [recoveringRider]
    );
    const recoveringOrder = await order("rider-online-redispatch");
    assert.equal(
      (await processDispatch(recoveringOrder, "no-rider-" + randomUUID(), 1)).result,
      "NO_RIDER"
    );
    for (let round = 1; round < 5; round++) {
      await appPool.query(
        `INSERT INTO dispatch_outbox (order_id, event_type, payload)
         VALUES ($1, 'ORDER_REDISPATCH', $2::jsonb)`,
        [
          recoveringOrder,
          JSON.stringify({
            orderId: recoveringOrder,
            roundKey: `exhausted-${round}-${randomUUID()}`
          })
        ]
      );
    }

    const { updateRiderAvailability } = require(
      "../src/repositories/riders/rider.repository"
    );
    assert.equal(
      await updateRiderAvailability(recoveringRider, "AVAILABLE"),
      "UPDATED"
    );
    const onlineSignal = await appPool.query(
      `SELECT id FROM dispatch_outbox
       WHERE order_id = $1 AND event_type = 'ORDER_REDISPATCH'
         AND payload->>'roundKey' LIKE 'rider-online-%'`,
      [recoveringOrder]
    );
    assert.equal(onlineSignal.rowCount, 1);
    assert.equal(
      (await processDispatch(
        recoveringOrder,
        "online-" + randomUUID(),
        1
      )).result,
      "OFFERS_CREATED"
    );
    const recoveredOffers = await offers(recoveringOrder);
    assert.deepEqual(recoveredOffers.map(offer => offer.rider_id), [recoveringRider]);
    const recoveredAcceptances = await Promise.all([
      acceptDispatchOffer(recoveredOffers[0].id, recoveringRider),
      acceptDispatchOffer(recoveredOffers[0].id, recoveringRider)
    ]);
    assert.equal(recoveredAcceptances.filter(result => result === "ACCEPTED").length, 1);
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1 AND status='ACTIVE'",
      [recoveringOrder]
    )).rows[0].count), 1);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const locationRecoveringRider = await rider(0, 5);
    await appPool.query(
      "UPDATE riders SET last_location_at=clock_timestamp()-INTERVAL '61 seconds' WHERE id=$1",
      [locationRecoveringRider]
    );
    const locationRecoveringOrder = await order("rider-location-redispatch");
    for (let round = 1; round <= 5; round++) {
      assert.equal(
        (await processDispatch(
          locationRecoveringOrder,
          "stale-location-" + round + "-" + randomUUID(),
          round
        )).result,
        "NO_RIDER"
      );
    }
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM dispatch_outbox WHERE order_id=$1 AND event_type='ORDER_REDISPATCH'",
      [locationRecoveringOrder]
    )).rows[0].count), 5);

    const { saveRiderLocation } = require(
      "../src/repositories/riders/rider.repository"
    );
    assert.equal(
      await saveRiderLocation(locationRecoveringRider, {
        latitude: 0,
        longitude: 0,
        recordedAt: new Date().toISOString()
      }),
      "UPDATED"
    );
    const locationRecoveryEvent = await appPool.query(
      `SELECT id FROM dispatch_outbox
       WHERE order_id=$1 AND event_type='ORDER_REDISPATCH'
         AND payload->>'roundKey' LIKE 'rider-online-%'`,
      [locationRecoveringOrder]
    );
    assert.equal(locationRecoveryEvent.rowCount, 1);
    assert.equal(
      (await processDispatch(
        locationRecoveringOrder,
        "location-online-" + randomUUID(),
        1
      )).result,
      "OFFERS_CREATED"
    );
    const locationRecoveredOffer = (await offers(locationRecoveringOrder))[0];
    assert.equal(locationRecoveredOffer.rider_id, locationRecoveringRider);
    assert.deepEqual(
      (await getPendingRiderOffers(locationRecoveringRider))
        .map(offer => offer.offer_id),
      [locationRecoveredOffer.id]
    );
    assert.equal(
      await acceptDispatchOffer(locationRecoveredOffer.id, locationRecoveringRider),
      "ACCEPTED"
    );
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1 AND status='ACTIVE'",
      [locationRecoveringOrder]
    )).rows[0].count), 1);

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const offlineRider = await rider(0, 5);
    await appPool.query(
      "UPDATE riders SET availability_status='OFFLINE' WHERE id=$1",
      [offlineRider]
    );
    const missingLocationRider = await rider(0, 5);
    await appPool.query(
      `UPDATE riders
       SET availability_status='OFFLINE',
           latest_latitude=NULL, latest_longitude=NULL, last_location_at=NULL
       WHERE id=$1`,
      [missingLocationRider]
    );
    assert.equal(
      await updateRiderAvailability(missingLocationRider, "AVAILABLE"),
      "LOCATION_REQUIRED"
    );
    const staleLocationRider = await rider(0, 5);
    await appPool.query(
      "UPDATE riders SET last_location_at=clock_timestamp()-INTERVAL '61 seconds' WHERE id=$1",
      [staleLocationRider]
    );
    assert.equal(
      await updateRiderAvailability(staleLocationRider, "AVAILABLE"),
      "LOCATION_REQUIRED"
    );
    const insufficientCapacityRider = await rider(0, 1);
    const nearlyStaleRider = await rider(0, 5);
    await appPool.query(
      "UPDATE riders SET last_location_at=clock_timestamp()-INTERVAL '59 seconds' WHERE id=$1",
      [nearlyStaleRider]
    );
    const eligibleRider = await rider(0, 5);
    const filteredOrder = await order("candidate-eligibility-filters");
    await appPool.query(
      "UPDATE orders SET status='READY_FOR_DISPATCH' WHERE id=$1",
      [filteredOrder]
    );
    const filteredCandidates = await require(
      "../src/repositories/dispatch/rider-candidate.repository"
    ).findEligibleRiders(filteredOrder);
    assert.deepEqual(
      filteredCandidates.map(candidate => candidate.rider_id).sort(),
      [eligibleRider, nearlyStaleRider].sort()
    );
    assert.equal(
      (await processDispatch(
        filteredOrder,
        "eligibility-" + randomUUID(),
        1
      )).result,
      "OFFERS_CREATED"
    );
    assert.deepEqual(
      (await offers(filteredOrder)).map(offer => offer.rider_id),
      [filteredCandidates[0].rider_id]
    );

    await appPool.query("UPDATE riders SET availability_status='OFFLINE'");
    const acceptanceOrder = await order("stale-offer-acceptance");
    await appPool.query(
      "UPDATE orders SET status='READY_FOR_DISPATCH' WHERE id=$1",
      [acceptanceOrder]
    );
    const acceptanceRider = await rider(0, 5);
    assert.equal(
      (await processDispatch(
        acceptanceOrder,
        "stale-acceptance-" + randomUUID(),
        1
      )).result,
      "OFFERS_CREATED"
    );
    const staleAcceptanceOffer = (await offers(acceptanceOrder))[0];
    assert.equal(staleAcceptanceOffer.rider_id, acceptanceRider);
    await appPool.query(
      "UPDATE riders SET last_location_at=clock_timestamp()-INTERVAL '61 seconds' WHERE id=$1",
      [acceptanceRider]
    );
    assert.equal(
      await acceptDispatchOffer(staleAcceptanceOffer.id, acceptanceRider),
      "RIDER_NOT_AVAILABLE"
    );
    assert.equal(
      (await appPool.query(
        "SELECT status FROM orders WHERE id=$1",
        [acceptanceOrder]
      )).rows[0].status,
      "READY_FOR_DISPATCH"
    );

    const staleRedispatchOrder = await order("stale-rider-redispatch");
    await appPool.query(
      "UPDATE orders SET status='READY_FOR_DISPATCH' WHERE id=$1",
      [staleRedispatchOrder]
    );
    const staleRedispatchRider = await rider(0, 5);
    assert.equal(
      (await processDispatch(
        staleRedispatchOrder,
        "stale-redispatch-" + randomUUID(),
        1
      )).result,
      "OFFERS_CREATED"
    );
    await appPool.query(
      `UPDATE riders
       SET last_location_at=clock_timestamp()-INTERVAL '61 seconds'
       WHERE id=$1`,
      [staleRedispatchRider]
    );
    await appPool.query(
      `UPDATE dispatch_offers
       SET created_at=clock_timestamp()-INTERVAL '2 seconds',
           expires_at=clock_timestamp()-INTERVAL '1 second'
       WHERE order_id=$1 AND status='PENDING'`,
      [staleRedispatchOrder]
    );
    await expireOffersAndScheduleRedispatch();
    assert.equal(
      (await appPool.query(
        `SELECT status FROM dispatch_offers
         WHERE order_id=$1 AND rider_id=$2`,
        [staleRedispatchOrder, staleRedispatchRider]
      )).rows[0].status,
      "EXPIRED"
    );
    assert.equal(
      Number((await appPool.query(
        `SELECT count(*) FROM dispatch_outbox
         WHERE order_id=$1 AND event_type='ORDER_REDISPATCH'`,
        [staleRedispatchOrder]
      )).rows[0].count),
      1
    );
    assert.equal(
      (await processDispatch(
        staleRedispatchOrder,
        "stale-redispatch-retry-" + randomUUID(),
        2
      )).result,
      "NO_RIDER"
    );
    assert.equal(
      Number((await appPool.query("SELECT count(*) FROM dispatch_offers WHERE order_id=$1 AND status=$2", [staleRedispatchOrder, "PENDING"])).rows[0].count),
      0
    );
  } finally {
    try {
      if (appPool) await appPool.end();
    } finally {
      try {
        if (client) {
          try {
            await client.query("ROLLBACK");
            if (schemaCreated) await client.query(`DROP SCHEMA "${schema}" CASCADE`);
          } finally {
            client.release();
          }
        }
      } finally {
        await admin.end();
      }
    }
  }
});



