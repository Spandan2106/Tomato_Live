const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");
const {
  computeWebhookSignature
} = require("../src/utils/payment-webhook-signature");

test("payment webhook enforces signature, idempotency, amount match, and payment-gated dispatch", {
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

  const schema = "payment_test_" + randomUUID().replaceAll("-", "");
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
  const previousWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const previousTolerance = process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS;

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

    const webhookSecret = "whsec_test_" + randomUUID();
    process.env.DATABASE_URL = databaseUrl.toString();
    process.env.JWT_SECRET = "payment-jwt-" + randomUUID();
    process.env.PAYMENT_WEBHOOK_SECRET = webhookSecret;
    process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS = "300";

    appPool = require("../src/config/database").default;
    const express = require("express");
    const app = express();
    app.use("/api/payments", require("../src/routes/payments/payment.routes").default);
    app.use(express.json({ limit: "100kb" }));
    const { createOrder } = require("../src/services/orders/order.service");
    const { processDispatch } = require("../src/repositories/dispatch/dispatch.repository");
    const { findEligibleRiders } = require("../src/repositories/dispatch/rider-candidate.repository");
    const { acceptDispatchOffer } = require("../src/repositories/dispatch/offer-acceptance.repository");
    const { cancelCustomerOrder } = require("../src/repositories/orders/order-cancellation.repository");

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const webhookUrl = `${baseUrl}/api/payments/webhook`;

    const postWebhook = (rawBody, { timestamp = Math.floor(Date.now() / 1000), signature, contentType = "application/json" } = {}) => {
      const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, "utf8");
      const sig = signature ?? computeWebhookSignature(timestamp, bodyBuffer, webhookSecret);
      return fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          "X-Signature": `t=${timestamp},v1=${sig}`
        },
        body: bodyBuffer
      });
    };

    const createUser = async role => (
      await appPool.query(
        `INSERT INTO users(name, email, role) VALUES ('Test', $1, $2) RETURNING id`,
        [randomUUID() + "@example.test", role]
      )
    ).rows[0].id;

    const customerId = await createUser("CUSTOMER");
    const riderId = await createUser("RIDER");
    await appPool.query(
      `INSERT INTO riders(id, availability_status, max_capacity, approved,
        latest_latitude, latest_longitude, last_location_at)
       VALUES ($1, 'AVAILABLE', 5, TRUE, 22.5726, 88.3639, clock_timestamp())`,
      [riderId]
    );

    const chilliPaneer = (
      await appPool.query("SELECT id, price FROM menu_items WHERE name = 'Chilli Paneer'")
    ).rows[0];
    assert.equal(Number(chilliPaneer.price), 159);

    const created = await createOrder(customerId, randomUUID(), {
      deliveryLatitude: 22.5726,
      deliveryLongitude: 88.3639,
      items: [{ menuItemId: chilliPaneer.id, quantity: 1 }]
    });
    assert.equal(created.type, "CREATED");
    const orderId = created.response.data.id;
    // Exercise the existing prepaid path independently of new pay-later orders.
    await appPool.query(
      "UPDATE orders SET payment_required = TRUE WHERE id = $1",
      [orderId]
    );
    await appPool.query(
      "DELETE FROM dispatch_outbox WHERE order_id = $1 AND event_type = 'ORDER_CREATED'",
      [orderId]
    );
    assert.equal(created.response.status, "CREATED");
    assert.equal(created.response.paymentStatus, "PENDING");
    assert.equal(created.response.totalAmount, 159);

    // Unpaid order has no dispatch outbox event and cannot be dispatched or accepted.
    assert.equal(
      Number((await appPool.query(
        "SELECT count(*) FROM dispatch_outbox WHERE order_id = $1",
        [orderId]
      )).rows[0].count),
      0
    );
    assert.equal((await processDispatch(orderId, "unpaid-job", 1)).result, "SKIPPED");
    assert.deepEqual(await findEligibleRiders(orderId), []);
    const unpaidOffer = (await appPool.query(
      `INSERT INTO dispatch_offers (order_id, rider_id, expires_at)
       VALUES ($1, $2, clock_timestamp() + INTERVAL '5 minutes') RETURNING id`,
      [orderId, riderId]
    )).rows[0].id;
    assert.equal(await acceptDispatchOffer(unpaidOffer, riderId), "ORDER_NOT_AVAILABLE");
    await appPool.query("DELETE FROM dispatch_offers WHERE id = $1", [unpaidOffer]);

    // Invalid signature rejected with 401.
    const rawValid = `{\n  "id": "evt_ok_1",\n  "data": { "amount": 159, "order_id": "${orderId}" },\n  "type": "payment.succeeded"\n}`;
    const badSigResponse = await postWebhook(rawValid, { signature: "0".repeat(64) });
    assert.equal(badSigResponse.status, 401);

    // Stale timestamp rejected with 401.
    const staleResponse = await postWebhook(rawValid, {
      timestamp: Math.floor(Date.now() / 1000) - 600
    });
    assert.equal(staleResponse.status, 401);

    // Malformed JSON rejected with 400.
    const malformedJsonResponse = await postWebhook("{not valid json");
    assert.equal(malformedJsonResponse.status, 400);

    // Nonexistent order rejected with 404.
    const missingOrderResponse = await postWebhook(JSON.stringify({
      id: "evt_missing_order",
      type: "payment.succeeded",
      data: { order_id: randomUUID(), amount: 159 }
    }));
    assert.equal(missingOrderResponse.status, 404);

    // Amount mismatch rejected with 409 without mutating order or recording payment.
    const mismatchResponse = await postWebhook(JSON.stringify({
      id: "evt_mismatch",
      type: "payment.succeeded",
      data: { order_id: orderId, amount: 158.99 }
    }));
    assert.equal(mismatchResponse.status, 409);
    assert.equal(
      (await appPool.query("SELECT payment_status FROM orders WHERE id = $1", [orderId])).rows[0].payment_status,
      "PENDING"
    );
    assert.equal(
      Number((await appPool.query("SELECT count(*) FROM payments WHERE order_id = $1", [orderId])).rows[0].count),
      0
    );

    // payment.failed marks payment FAILED without queueing dispatch.
    const failedEvent = await postWebhook(JSON.stringify({
      id: "evt_failed_1",
      type: "payment.failed",
      data: { order_id: orderId, amount: 159 }
    }));
    assert.equal(failedEvent.status, 200);
    const afterFailure = (await appPool.query(
      "SELECT status, payment_status, paid_at FROM orders WHERE id = $1",
      [orderId]
    )).rows[0];
    assert.equal(afterFailure.status, "CREATED");
    assert.equal(afterFailure.payment_status, "FAILED");
    assert.equal(afterFailure.paid_at, null);
    assert.equal((await processDispatch(orderId, "failed-payment-job", 1)).result, "SKIPPED");

    // Valid payment.succeeded with non-canonical raw JSON bytes transitions order & queues dispatch.
    const successResponse = await postWebhook(rawValid);
    assert.equal(successResponse.status, 200);
    const successBody = await successResponse.json();
    assert.equal(successBody.success, true);
    assert.equal(successBody.duplicate, false);
    assert.equal(successBody.data.orderStatus, "READY_FOR_DISPATCH");
    assert.equal(successBody.data.paymentStatus, "PAID");

    const paidOrder = (await appPool.query(
      "SELECT status, payment_status, paid_at FROM orders WHERE id = $1",
      [orderId]
    )).rows[0];
    assert.equal(paidOrder.status, "READY_FOR_DISPATCH");
    assert.equal(paidOrder.payment_status, "PAID");
    assert.ok(paidOrder.paid_at);
    assert.equal(
      Number((await appPool.query(
        "SELECT count(*) FROM dispatch_outbox WHERE order_id = $1 AND event_type = 'ORDER_CREATED'",
        [orderId]
      )).rows[0].count),
      1
    );

    // Duplicate event ID (sequential and concurrent) is processed idempotently.
    const duplicateResponses = await Promise.all([
      postWebhook(rawValid),
      postWebhook(rawValid)
    ]);
    for (const res of duplicateResponses) {
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.success, true);
      assert.equal(body.duplicate, true);
    }
    assert.equal(
      Number((await appPool.query(
        "SELECT count(*) FROM payments WHERE order_id = $1 AND status = 'SUCCEEDED'",
        [orderId]
      )).rows[0].count),
      1
    );

    // Reusing the same event ID with a tampered payload returns 409.
    const conflictResponse = await postWebhook(JSON.stringify({
      id: "evt_ok_1",
      type: "payment.succeeded",
      data: { order_id: orderId, amount: 160 }
    }));
    assert.equal(conflictResponse.status, 409);

    // A different payment.succeeded event for an already-paid order returns 409.
    const doublePayResponse = await postWebhook(JSON.stringify({
      id: "evt_ok_2",
      type: "payment.succeeded",
      data: { order_id: orderId, amount: 159 }
    }));
    assert.equal(doublePayResponse.status, 409);

    // A late payment.failed event must not downgrade an already-paid order.
    const lateFailureResponse = await postWebhook(JSON.stringify({
      id: "evt_late_fail",
      type: "payment.failed",
      data: { order_id: orderId, amount: 159 }
    }));
    assert.equal(lateFailureResponse.status, 200);
    assert.equal(
      (await appPool.query("SELECT payment_status FROM orders WHERE id = $1", [orderId])).rows[0].payment_status,
      "PAID"
    );

    // Once paid, dispatch and rider offer acceptance succeed.
    assert.equal((await processDispatch(orderId, "paid-job", 1)).result, "OFFERS_CREATED");
    const offerId = (await appPool.query(
      "SELECT id FROM dispatch_offers WHERE order_id = $1 AND status = 'PENDING'",
      [orderId]
    )).rows[0].id;
    assert.equal(await acceptDispatchOffer(offerId, riderId), "ACCEPTED");

    // Future online payment can settle a pay-later order after dispatch starts.
    const payLaterOrder = (await createOrder(customerId, randomUUID(), {
      deliveryLatitude: 22.5726,
      deliveryLongitude: 88.3639,
      items: [{ menuItemId: chilliPaneer.id, quantity: 1 }]
    })).response.data.id;
    const payLaterRider = await createUser("RIDER");
    await appPool.query(
      `INSERT INTO riders(id, availability_status, max_capacity, approved,
        latest_latitude, latest_longitude, last_location_at)
       VALUES ($1, 'AVAILABLE', 5, TRUE, 22.5726, 88.3639, clock_timestamp())`,
      [payLaterRider]
    );
    assert.equal(
      (await processDispatch(payLaterOrder, "pay-later-online-job", 1)).result,
      "OFFERS_CREATED"
    );
    const onlinePaymentResponse = await postWebhook(JSON.stringify({
      id: "evt_pay_later_online",
      type: "payment.succeeded",
      data: { order_id: payLaterOrder, amount: 159 }
    }));
    assert.equal(onlinePaymentResponse.status, 200);
    assert.equal(
      (await onlinePaymentResponse.json()).data.orderStatus,
      "READY_FOR_DISPATCH"
    );
    const settledOrder = (await appPool.query(
      "SELECT status, payment_status, payment_required, paid_at FROM orders WHERE id = $1",
      [payLaterOrder]
    )).rows[0];
    assert.equal(settledOrder.status, "READY_FOR_DISPATCH");
    assert.equal(settledOrder.payment_status, "PAID");
    assert.equal(settledOrder.payment_required, false);
    assert.ok(settledOrder.paid_at);
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM dispatch_outbox WHERE order_id = $1 AND event_type = 'ORDER_CREATED'",
      [payLaterOrder]
    )).rows[0].count), 1);

    // Payment webhook for a cancelled order returns 409.
    const cancelledOrder = (await createOrder(customerId, randomUUID(), {
      deliveryLatitude: 22.5726,
      deliveryLongitude: 88.3639,
      items: [{ menuItemId: chilliPaneer.id, quantity: 1 }]
    })).response.data.id;
    await appPool.query(
      "UPDATE orders SET payment_required = TRUE WHERE id = $1",
      [cancelledOrder]
    );
    await appPool.query(
      "DELETE FROM dispatch_outbox WHERE order_id = $1 AND event_type = 'ORDER_CREATED'",
      [cancelledOrder]
    );
    assert.equal(await cancelCustomerOrder(cancelledOrder, customerId), "CANCELLED");
    const cancelledPayResponse = await postWebhook(JSON.stringify({
      id: "evt_cancelled",
      type: "payment.succeeded",
      data: { order_id: cancelledOrder, amount: 159 }
    }));
    assert.equal(cancelledPayResponse.status, 409);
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
        if (previousWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
        else process.env.PAYMENT_WEBHOOK_SECRET = previousWebhookSecret;
        if (previousTolerance === undefined) delete process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS;
        else process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS = previousTolerance;
      }
    }
  }
});

test("migration 012 preserves legacy in-flight orders without marking them paid and stays idempotent", {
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

  const schema = "payment_legacy_test_" + randomUUID().replaceAll("-", "");
  const options = `-c search_path=${schema},public`;
  databaseUrl.searchParams.set("options", options);
  const admin = new Pool({ connectionString: url });
  let client;
  let appPool;
  let schemaCreated = false;
  const previousDatabaseUrl = process.env.DATABASE_URL;

  try {
    client = await admin.connect();
    await client.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await client.query(`SET search_path TO "${schema}", public`);

    const migrations = path.join(__dirname, "../database/migrations");
    const migrationFiles = readdirSync(migrations)
      .filter(name => name.endsWith(".sql"))
      .sort();

    // Apply only 001..011 first to simulate an existing pre-payment database.
    for (const file of migrationFiles.filter(name => !name.startsWith("012_"))) {
      const sql = readFileSync(path.join(migrations, file), "utf8")
        .replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "");
      await client.query(sql);
    }

    const customerId = (await client.query(
      "INSERT INTO users(name, email, role) VALUES ('Legacy Customer', $1, 'CUSTOMER') RETURNING id",
      [randomUUID() + "@example.test"]
    )).rows[0].id;
    const riderId = (await client.query(
      "INSERT INTO users(name, email, role) VALUES ('Legacy Rider', $1, 'RIDER') RETURNING id",
      [randomUUID() + "@example.test"]
    )).rows[0].id;
    await client.query(
      `INSERT INTO riders(id, availability_status, max_capacity, current_load, approved,
        latest_latitude, latest_longitude, last_location_at)
       VALUES ($1, 'AVAILABLE', 5, 1, TRUE, 22.5726, 88.3639, clock_timestamp())`,
      [riderId]
    );

    const insertLegacyOrder = async (status, capacity = 1) => (
      await client.query(
        `INSERT INTO orders(customer_id, status, required_capacity, total_amount,
          delivery_latitude, delivery_longitude)
         VALUES ($1, $2, $3, 159.00, 22.5726, 88.3639) RETURNING id`,
        [customerId, status, capacity]
      )
    ).rows[0].id;

    const legacyCreatedId = await insertLegacyOrder("CREATED");
    const legacyReadyId = await insertLegacyOrder("READY_FOR_DISPATCH");
    const legacyAssignedId = await insertLegacyOrder("ASSIGNED");
    const legacyDeliveredId = await insertLegacyOrder("DELIVERED");
    await client.query(
      `INSERT INTO assignments(order_id, rider_id, status, assigned_capacity)
       VALUES ($1, $2, 'ACTIVE', 1)`,
      [legacyAssignedId, riderId]
    );

    // Apply migration 012 twice to confirm upgrade safety and idempotency.
    const migration012 = readFileSync(path.join(migrations, "012_payments_and_webhooks.sql"), "utf8");
    await client.query(migration012);
    await client.query(migration012);

    const states = await client.query(
      `SELECT id, status, payment_status, payment_required, paid_at
       FROM orders WHERE id = ANY($1::uuid[])`,
      [[legacyCreatedId, legacyReadyId, legacyAssignedId, legacyDeliveredId]]
    );
    const byId = new Map(states.rows.map(row => [row.id, row]));

    // Pre-existing CREATED order still requires payment.
    assert.equal(byId.get(legacyCreatedId).payment_required, true);
    assert.equal(byId.get(legacyCreatedId).payment_status, "PENDING");
    assert.equal(byId.get(legacyCreatedId).paid_at, null);

    // Pre-existing orders past CREATED are exempted without fabricating PAID.
    for (const id of [legacyReadyId, legacyAssignedId, legacyDeliveredId]) {
      assert.equal(byId.get(id).payment_required, false);
      assert.equal(byId.get(id).payment_status, "PENDING");
      assert.equal(byId.get(id).paid_at, null);
    }

    process.env.DATABASE_URL = databaseUrl.toString();
    delete require.cache[require.resolve("../src/config/database")];
    delete require.cache[require.resolve("../src/repositories/dispatch/assignment-lifecycle.repository")];
    delete require.cache[require.resolve("../src/repositories/dispatch/rider-candidate.repository")];
    delete require.cache[require.resolve("../src/repositories/dispatch/redispatch.repository")];
    delete require.cache[require.resolve("../src/repositories/dispatch/dispatch.repository")];
    appPool = require("../src/config/database").default;
    const { transitionRiderOrder } = require("../src/repositories/dispatch/assignment-lifecycle.repository");
    const { processDispatch } = require("../src/repositories/dispatch/dispatch.repository");

    // Legacy ASSIGNED order can still transition PICKED_UP -> DELIVERED.
    assert.equal(await transitionRiderOrder(legacyAssignedId, riderId, "PICKED_UP"), "UPDATED");
    assert.equal(await transitionRiderOrder(legacyAssignedId, riderId, "DELIVERED"), "UPDATED");

    // Legacy READY_FOR_DISPATCH order remains dispatchable.
    assert.equal((await processDispatch(legacyReadyId, "legacy-ready-job", 1)).result, "OFFERS_CREATED");

    // Pre-existing CREATED order remains blocked from dispatch until paid.
    assert.equal((await processDispatch(legacyCreatedId, "legacy-created-job", 1)).result, "SKIPPED");

    // Disabling payment_required after creation is blocked by trigger.
    await assert.rejects(
      appPool.query("UPDATE orders SET payment_required = FALSE WHERE id = $1", [legacyCreatedId]),
      error => error.code === "23514"
    );
  } finally {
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
      }
    }
  }
});
