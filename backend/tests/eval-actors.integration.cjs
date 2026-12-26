const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");

test("evaluator actors authenticate and complete an offer-gated dispatch", {
  skip: !process.env.TEST_DATABASE_URL &&
    "Set TEST_DATABASE_URL to the disposable tomato_live_test database"
}, async () => {
  const url = process.env.TEST_DATABASE_URL;
  const databaseUrl = new URL(url);
  if (!["postgres:", "postgresql:"].includes(databaseUrl.protocol)) {
    throw new Error("TEST_DATABASE_URL must be a PostgreSQL URL");
  }
  if (decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, "")) !== "tomato_live_test") {
    throw new Error("TEST_DATABASE_URL must point to tomato_live_test");
  }

  const schema = "eval_actor_test_" + randomUUID().replaceAll("-", "");
  const options = `-c search_path=${schema},public`;
  databaseUrl.searchParams.set("options", options);
  const probe = new Client({ connectionString: databaseUrl.toString() });
  assert.equal(probe.getStartupConf().options, options);

  const admin = new Pool({ connectionString: url });
  let client;
  let appPool;
  let server;
  let schemaCreated = false;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousEvalEnabled = process.env.EVAL_ENABLED;
  const previousWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;

  try {
    client = await admin.connect();
    const database = await client.query("SELECT current_database() AS name");
    assert.equal(database.rows[0].name, "tomato_live_test");
    await client.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await client.query(`SET search_path TO "${schema}", public`);

    const migrations = path.join(__dirname, "../database/migrations");
    for (const file of readdirSync(migrations)
      .filter(name => name.endsWith(".sql"))
      .sort()) {
      const sql = readFileSync(path.join(migrations, file), "utf8")
        .replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "");
      await client.query(sql);
    }

    process.env.DATABASE_URL = databaseUrl.toString();
    process.env.JWT_SECRET = "eval-test-" + randomUUID();
    process.env.EVAL_ENABLED = "false";
    process.env.PAYMENT_WEBHOOK_SECRET = "eval-webhook-" + randomUUID();
    appPool = require("../src/config/database").default;
    const express = require("express");
    const app = express();
    app.use("/api/payments", require("../src/routes/payments/payment.routes").default);
    app.use(express.json());
    app.use("/api/eval", require("../src/routes/eval.routes").default);
    app.use("/api/riders", require("../src/routes/riders/rider.routes").default);
    app.use("/api/orders", require("../src/routes/orders/order.routes").default);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const requestActors = () => fetch(`${baseUrl}/api/eval/actors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        riders: 2,
        restaurants: 1,
        customers: 1,
        near: { lat: 22.5726, lng: 88.3639 },
        rider_capacity: 2
      })
    });

    assert.equal((await requestActors()).status, 404);
    process.env.EVAL_ENABLED = "true";
    const badRequest = await fetch(`${baseUrl}/api/eval/actors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ riders: 30, restaurants: 0, customers: 0 })
    });
    assert.equal(badRequest.status, 400);

    const actorResponse = await requestActors();
    assert.equal(actorResponse.status, 201);
    const actors = await actorResponse.json();
    assert.equal(actors.riders.length, 2);
    assert.equal(actors.restaurants.length, 1);
    assert.equal(actors.customers.length, 1);
    assert.equal(actors.riders[0].capacity, 2);
    for (const actor of [
      ...actors.riders,
      ...actors.restaurants,
      ...actors.customers
    ]) {
      assert.match(actor.token, /^[\w-]+\.[\w-]+\.[\w-]+$/);
      assert.equal(Object.hasOwn(actor, "password"), false);
    }

    const roleRows = await appPool.query(
      `SELECT users.role, users.password_hash IS NULL AS password_unset,
              riders.approved, riders.availability_status,
              riders.max_capacity, riders.last_location_at
       FROM users LEFT JOIN riders ON riders.id = users.id
       WHERE users.id = ANY($1::uuid[]) ORDER BY users.role`,
      [[
        ...actors.riders.map(actor => actor.id),
        ...actors.restaurants.map(actor => actor.id),
        ...actors.customers.map(actor => actor.id)
      ]]
    );
    assert.deepEqual(
      roleRows.rows.map(row => row.role).sort(),
      ["CUSTOMER", "RESTAURANT", "RIDER", "RIDER"]
    );
    assert.ok(roleRows.rows.every(row => row.password_unset));
    const riderRows = roleRows.rows.filter(row => row.role === "RIDER");
    assert.ok(riderRows.every(row =>
      row.approved &&
      row.availability_status === "AVAILABLE" &&
      Number(row.max_capacity) === 2 &&
      row.last_location_at !== null
    ));

    const rider = actors.riders[0];
    const otherRider = actors.riders[1];
    const wrongIdentity = await fetch(
      `${baseUrl}/api/riders/${otherRider.id}/offers`,
      { headers: { Authorization: `Bearer ${rider.token}` } }
    );
    assert.equal(wrongIdentity.status, 403);

    const locationResponse = await fetch(
      `${baseUrl}/api/riders/${rider.id}/location`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rider.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          latitude: 22.5726,
          longitude: 88.3639,
          recordedAt: new Date().toISOString()
        })
      }
    );
    assert.equal(locationResponse.status, 200);

    const customer = actors.customers[0];
    const burger = (await appPool.query(
      "SELECT id FROM menu_items WHERE name = 'Veg Burger'"
    )).rows[0].id;
    const orderResponse = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${customer.token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID()
      },
      body: JSON.stringify({
        deliveryLatitude: 22.5726,
        deliveryLongitude: 88.3639,
        items: [{ menuItemId: burger, quantity: 1 }]
      })
    });
    assert.equal(orderResponse.status, 201);
    const createdOrder = await orderResponse.json();
    assert.equal(createdOrder.id, createdOrder.data.id);
    assert.equal(createdOrder.status, "CREATED");
    assert.equal(createdOrder.paymentStatus, "PENDING");
    assert.equal(createdOrder.totalAmount, createdOrder.data.totalAmount);
    assert.ok(createdOrder.totalAmount > 0);

    const { processDispatch } = require(
      "../src/repositories/dispatch/dispatch.repository"
    );
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM dispatch_outbox WHERE order_id=$1",
      [createdOrder.id]
    )).rows[0].count), 0);
    assert.equal(
      (await processDispatch(createdOrder.id, "eval-unpaid-" + randomUUID(), 1)).result,
      "SKIPPED"
    );

    const { computeWebhookSignature } = require("../src/utils/payment-webhook-signature");
    const paymentRaw = Buffer.from(JSON.stringify({
      id: "eval-pay-" + randomUUID(),
      type: "payment.succeeded",
      data: { order_id: createdOrder.id, amount: createdOrder.totalAmount }
    }));
    const paymentTimestamp = Math.floor(Date.now() / 1000);
    const paymentSig = computeWebhookSignature(
      paymentTimestamp,
      paymentRaw,
      process.env.PAYMENT_WEBHOOK_SECRET
    );
    const paymentResponse = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Signature": `t=${paymentTimestamp},v1=${paymentSig}`
      },
      body: paymentRaw
    });
    assert.equal(paymentResponse.status, 200);
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM dispatch_outbox WHERE order_id=$1 AND event_type='ORDER_CREATED'",
      [createdOrder.id]
    )).rows[0].count), 1);

    assert.equal(
      (await processDispatch(createdOrder.id, "eval-" + randomUUID(), 1)).result,
      "OFFERS_CREATED"
    );
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1 AND status='ACTIVE'",
      [createdOrder.id]
    )).rows[0].count), 0);

    const offersByRider = await Promise.all(actors.riders.map(async actor => {
      const response = await fetch(
        `${baseUrl}/api/riders/${actor.id}/offers`,
        { headers: { Authorization: `Bearer ${actor.token}` } }
      );
      assert.equal(response.status, 200);
      const data = (await response.json()).data;
      return {
        actor,
        offer: data.find(item => item.order_id === createdOrder.id)
      };
    }));
    const selectedOffer = offersByRider.find(entry => entry.offer);
    assert.ok(selectedOffer);
    const assignedRider = selectedOffer.actor;
    const offer = selectedOffer.offer;

    const acceptUrl =
      `${baseUrl}/api/riders/${assignedRider.id}/offers/${offer.offer_id}/accept`;
    const acceptHeaders = { Authorization: `Bearer ${assignedRider.token}` };
    const acceptances = await Promise.all([
      fetch(acceptUrl, { method: "POST", headers: acceptHeaders }),
      fetch(acceptUrl, { method: "POST", headers: acceptHeaders })
    ]);
    const acceptanceBodies = await Promise.all(
      acceptances.map(response => response.json())
    );
    assert.equal(acceptanceBodies.filter(body => body.success).length, 1);
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id=$1 AND status='ACTIVE'",
      [createdOrder.id]
    )).rows[0].count), 1);

    const pickupResponse = await fetch(
      `${baseUrl}/api/orders/${createdOrder.id}/status`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${assignedRider.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ status: "PICKED_UP" })
      }
    );
    assert.equal(pickupResponse.status, 200);
    const deliveryResponse = await fetch(
      `${baseUrl}/api/orders/${createdOrder.id}/status`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${assignedRider.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ status: "DELIVERED" })
      }
    );
    assert.equal(deliveryResponse.status, 200);

    const finalOrderResponse = await fetch(
      `${baseUrl}/api/orders/${createdOrder.id}`,
      { headers: { Authorization: `Bearer ${customer.token}` } }
    );
    assert.equal(finalOrderResponse.status, 200);
    const finalOrder = await finalOrderResponse.json();
    assert.equal(finalOrder.id, createdOrder.id);
    assert.equal(finalOrder.status, "DELIVERED");
    assert.equal(finalOrder.data.status, "DELIVERED");
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
    try {
      if (appPool) await appPool.end();
    } finally {
      try {
        if (client) {
          try {
            if (schemaCreated) {
              await client.query(`DROP SCHEMA "${schema}" CASCADE`);
            }
          } finally {
            client.release();
          }
        }
      } finally {
        await admin.end();
        if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previousDatabaseUrl;
        if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousJwtSecret;
        if (previousEvalEnabled === undefined) delete process.env.EVAL_ENABLED;
        else process.env.EVAL_ENABLED = previousEvalEnabled;
        if (previousWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
        else process.env.PAYMENT_WEBHOOK_SECRET = previousWebhookSecret;
      }
    }
  }
});
