const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");

test("dispatch lifecycle and concurrency in an isolated PostgreSQL schema", {
  skip: !process.env.TEST_DATABASE_URL && "Set TEST_DATABASE_URL to a disposable PostgreSQL database"
}, async () => {
  const url = process.env.TEST_DATABASE_URL;
  const admin = new Pool({ connectionString: url });
  const schema = "dispatch_test_" + randomUUID().replaceAll("-", "");
  let client;
  let appPool;
  try {
    client = await admin.connect();
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    const dir = path.join(__dirname, "../database/migrations");
    for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(path.join(dir, file), "utf8")
        .replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "");
      await client.query(sql);
    }
    process.env.DATABASE_URL = url;
    process.env.PGOPTIONS = `-c search_path=${schema},public`;
    appPool = require("../src/config/database").default;
    const { processDispatch } = require("../src/repositories/dispatch/dispatch.repository");
    const { acceptDispatchOffer } = require("../src/repositories/dispatch/offer-acceptance.repository");
    const { expireOffersAndScheduleRedispatch } = require("../src/repositories/dispatch/offer-expiration.repository");
    const { createOrderTransaction } = require("../src/repositories/orders/order.repository");
    const checkSchema = await appPool.query("SELECT current_schema() AS name");
    assert.equal(checkSchema.rows[0].name, schema);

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
  } finally {
    if (appPool) await appPool.end();
    if (client) {
      try { await client.query("ROLLBACK"); await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { client.release(); }
    }
    await admin.end();
  }
});
