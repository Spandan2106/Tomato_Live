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
    await client.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await client.query(`SET search_path TO "${schema}", public`);
    const dir = path.join(__dirname, "../database/migrations");
    for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(path.join(dir, file), "utf8")
        .replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "");
      await client.query(sql);
    }
    process.env.DATABASE_URL = isolatedUrl.toString();
    appPool = require("../src/config/database").default;
    const { processDispatch } = require("../src/repositories/dispatch/dispatch.repository");
    const { acceptDispatchOffer } = require("../src/repositories/dispatch/offer-acceptance.repository");
    const { expireOffersAndScheduleRedispatch } = require("../src/repositories/dispatch/offer-expiration.repository");
    const { persistTerminalDispatchJobFailure } = require("../src/services/dispatch/dispatch-job-failure.service");
    const { createOrderTransaction } = require("../src/repositories/orders/order.repository");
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
      "idempotency_keys"]) {
      assert.ok(present.has(name), `Missing isolated table: ${name}`);
    }

    const user = async role => (await appPool.query(
      "INSERT INTO users(name,email,role) VALUES ('Test',$1,$2) RETURNING id",
      [randomUUID() + "@example.test", role]
    )).rows[0].id;
    const customer = await user("CUSTOMER");
    const rider = async (latitude, capacity) => {
      const id = await user("RIDER");
      await appPool.query(`INSERT INTO riders(id, availability_status, max_capacity,
        latest_latitude, latest_longitude, last_location_at)
        VALUES ($1,'AVAILABLE',$2,$3,0,clock_timestamp())`, [id, capacity, latitude]);
      return id;
    };
    const order = async key => {
      const result = await createOrderTransaction(customer, key, "a".repeat(64), {
        deliveryLatitude: 0, deliveryLongitude: 0,
        items: [{ name: "Meal", quantity: 1, capacityUnits: 2 }]
      });
      assert.equal(result.type, "CREATED");
      return result.response.data.id;
    };
    const offers = async id => (await appPool.query(
      "SELECT id, rider_id, status FROM dispatch_offers WHERE order_id = $1 ORDER BY rider_id", [id]
    )).rows;
    const first = await rider(0, 5);
    const second = await rider(1, 5);
    const id = await order("first");
    const jobs = await Promise.all([
      processDispatch(id, "job-a", 1), processDispatch(id, "job-b", 1)
    ]);
    assert.equal(jobs.filter(j => j.result === "OFFERS_CREATED").length, 1);
    const pending = await offers(id);
    assert.equal(pending.length, 2);
    const accepted = await Promise.all(pending.map(o => acceptDispatchOffer(o.id, o.rider_id)));
    assert.equal(accepted.filter(r => r === "ACCEPTED").length, 1);
    assert.deepEqual((await offers(id)).map(o => o.status).sort(), ["ACCEPTED", "CANCELLED"]);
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
