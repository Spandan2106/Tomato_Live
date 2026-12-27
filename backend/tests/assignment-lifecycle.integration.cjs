const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");

test("assignment lifecycle and active rider eligibility in an isolated schema", {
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

  const schema = "lifecycle_test_" + randomUUID().replaceAll("-", "");
  const options = `-c search_path=${schema},public`;
  databaseUrl.searchParams.set("options", options);
  const probe = new Client({ connectionString: databaseUrl.toString() });
  assert.equal(probe.getStartupConf().options, options);

  const admin = new Pool({ connectionString: url });
  let client;
  let appPool;
  let server;
  let schemaCreated = false;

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
    process.env.JWT_SECRET = "lifecycle-test-" + randomUUID();
    appPool = require("../src/config/database").default;
    const { processDispatch } = require(
      "../src/repositories/dispatch/dispatch.repository"
    );
    const { acceptDispatchOffer } = require(
      "../src/repositories/dispatch/offer-acceptance.repository"
    );
    const { findEligibleRiders } = require(
      "../src/repositories/dispatch/rider-candidate.repository"
    );
    const { generateAccessToken } = require("../src/utils/jwt.utils");
    const riderRoutes = require("../src/routes/riders/rider.routes").default;
    const orderRoutes = require("../src/routes/orders/order.routes").default;
    const authRoutes = require("../src/routes/auth.routes").default;
    const userRoutes = require("../src/routes/user.routes").default;
    const currentSchema = await appPool.query(
      "SELECT current_schema() AS name"
    );
    assert.equal(currentSchema.rows[0].name, schema);

    const express = require("express");
    const app = express();
    app.use(express.json());
    app.use("/api/v1/auth", authRoutes);
    app.use("/api/v1/users", userRoutes);
    app.use("/api/orders", orderRoutes);
    app.use("/api/riders", riderRoutes);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}/api/riders`;
    const orderBaseUrl = `http://127.0.0.1:${address.port}/api/orders`;

    const authBaseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    const testEmail = randomUUID() + "@example.test";
    const testPassword = "test-password-" + randomUUID();
    const registration = await fetch(`${authBaseUrl}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Lifecycle Auth Test",
        email: testEmail,
        password: testPassword,
        role: "CUSTOMER"
      })
    });
    assert.equal(registration.status, 201);

    const login = await fetch(`${authBaseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testEmail, password: testPassword })
    });
    assert.equal(login.status, 200);
    const loginData = (await login.json()).data;
    const currentUser = await fetch(`${authBaseUrl}/users/me`, {
      headers: { Authorization: `Bearer ${loginData.accessToken}` }
    });
    assert.equal(currentUser.status, 200);
    const registeredUserId = (await currentUser.json()).data.id;
    const storedHash = await appPool.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [registeredUserId]
    );
    assert.ok(storedHash.rows[0].password_hash);
    assert.notEqual(storedHash.rows[0].password_hash, testPassword);

    const createUser = async (role, active = true) => (
      await appPool.query(
        `INSERT INTO users(name,email,role,is_active)
         VALUES ('Test',$1,$2,$3) RETURNING id`,
        [randomUUID() + "@example.test", role, active]
      )
    ).rows[0].id;

    const createRider = async (userId, availability, approved = true) => {
      await appPool.query(
        `INSERT INTO riders(
           id, availability_status, max_capacity, approved,
           latest_latitude, latest_longitude, last_location_at
         )
         VALUES ($1,$2,5,$3,0,0,clock_timestamp())`,
        [userId, availability, approved]
      );
    };

    const createOrder = async customerId => (
      await appPool.query(
        `INSERT INTO orders(
           customer_id,status,payment_status,payment_required,paid_at,required_capacity,
           delivery_latitude,delivery_longitude
         )
        VALUES ($1,'READY_FOR_DISPATCH','PENDING',FALSE,NULL,1,0,0) RETURNING id`,
        [customerId]
      )
    ).rows[0].id;

    const token = (userId, role) => generateAccessToken({ userId, role });
    const request = async (orderId, action, accessToken, body) => {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const options = { method: "POST", headers };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
      }
      const response = await fetch(
        `${baseUrl}/orders/${orderId}/${action}`,
        options
      );
      return { status: response.status, body: await response.json() };
    };
    const cancelRequest = async (orderId, accessToken) => {
      const response = await fetch(`${orderBaseUrl}/${orderId}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      return { status: response.status, body: await response.json() };
    };

    const customerId = await createUser("CUSTOMER");
    const activeRiderId = await createUser("RIDER");
    const otherRiderId = await createUser("RIDER");
    const inactiveRiderId = await createUser("RIDER");
    const unapprovedRiderId = await createUser("RIDER");
    await createRider(activeRiderId, "AVAILABLE");
    await createRider(otherRiderId, "OFFLINE");
    await createRider(inactiveRiderId, "AVAILABLE");
    await createRider(unapprovedRiderId, "AVAILABLE", false);

    const publicRiderRegistration = await fetch(`${authBaseUrl}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Unapproved Registration",
        email: randomUUID() + "@example.test",
        password: "test-password-" + randomUUID(),
        role: "RIDER",
        maxCapacity: 5
      })
    });
    assert.equal(publicRiderRegistration.status, 403);

    const publicAdminRegistration = await fetch(`${authBaseUrl}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Unapproved Admin",
        email: randomUUID() + "@example.test",
        password: "test-password-" + randomUUID(),
        role: "ADMIN"
      })
    });
    assert.equal(publicAdminRegistration.status, 403);

    const unapprovedOffers = await fetch(`${baseUrl}/offers`, {
      headers: {
        Authorization: `Bearer ${token(unapprovedRiderId, "RIDER")}`
      }
    });
    assert.equal(unapprovedOffers.status, 403);
    assert.equal(
      (await unapprovedOffers.json()).message,
      "Rider account is pending approval"
    );

    const activeToken = token(activeRiderId, "RIDER");
    const otherRiderToken = token(otherRiderId, "RIDER");
    const customerToken = token(customerId, "CUSTOMER");
    await appPool.query(
      "UPDATE users SET is_active = FALSE WHERE id = $1",
      [inactiveRiderId]
    );

    const orderId = await createOrder(customerId);
    const eligible = await findEligibleRiders(orderId);
    assert.deepEqual(eligible.map(rider => rider.rider_id), [activeRiderId]);
    await processDispatch(orderId, "lifecycle-" + randomUUID(), 1);
    const offers = await appPool.query(
      `SELECT id, rider_id FROM dispatch_offers
       WHERE order_id = $1 AND status = 'PENDING'`,
      [orderId]
    );
    assert.deepEqual(offers.rows.map(offer => offer.rider_id), [activeRiderId]);

    const accepted = await fetch(
      `${baseUrl}/offers/${offers.rows[0].id}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` }
      }
    );
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).success, true);

    const assigned = await appPool.query(
      `SELECT orders.status AS order_status,
              assignments.status AS assignment_status,
              riders.current_load
       FROM orders
       JOIN assignments ON assignments.order_id = orders.id
       JOIN riders ON riders.id = assignments.rider_id
       WHERE orders.id = $1`,
      [orderId]
    );
    assert.deepEqual(assigned.rows[0], {
      order_status: "ASSIGNED",
      assignment_status: "ACTIVE",
      current_load: "1.000"
    });

    const customerCompletion = await request(
      orderId, "complete", customerToken
    );
    assert.equal(customerCompletion.status, 403);

    const otherRiderCompletion = await request(
      orderId, "complete", otherRiderToken, { cashCollected: false }
    );
    assert.equal(otherRiderCompletion.status, 404);

    const prematureCompletion = await request(
      orderId, "complete", activeToken, { cashCollected: false }
    );
    assert.equal(prematureCompletion.status, 409);

    const cashConfirmedAtPickup = await request(
      orderId, "pickup", activeToken, { cashCollected: true }
    );
    assert.equal(cashConfirmedAtPickup.status, 400);

    const pickup = await request(orderId, "pickup", activeToken);
    assert.equal(pickup.status, 200);
    const cancelAfterPickup = await cancelRequest(orderId, customerToken);
    assert.equal(cancelAfterPickup.status, 409);
    const pickedUpState = await appPool.query(
      `SELECT orders.status AS order_status,
              orders.payment_status,
              orders.paid_at,
              assignments.status AS assignment_status
       FROM orders
       JOIN assignments ON assignments.order_id = orders.id
       WHERE orders.id = $1`,
      [orderId]
    );
    assert.deepEqual(pickedUpState.rows[0], {
      order_status: "PICKED_UP",
      payment_status: "PENDING",
      paid_at: null,
      assignment_status: "ACTIVE"
    });

    const completionWithoutCashDecision = await request(
      orderId, "complete", activeToken
    );
    assert.equal(completionWithoutCashDecision.status, 400);

    const completionAttempts = await Promise.all([
      request(orderId, "complete", activeToken, { cashCollected: true }),
      request(orderId, "complete", activeToken, { cashCollected: true })
    ]);
    assert.deepEqual(
      completionAttempts.map(result => result.status).sort(),
      [200, 409]
    );
    const completed = completionAttempts.find(result => result.status === 200);
    assert.deepEqual(completed.body.data, {
      orderId,
      status: "DELIVERED"
    });

    const completedState = await appPool.query(
      `SELECT orders.status AS order_status,
              orders.payment_status,
              orders.paid_at,
              assignments.status AS assignment_status,
              assignments.ended_at,
              riders.current_load
       FROM orders
       JOIN assignments ON assignments.order_id = orders.id
       JOIN riders ON riders.id = assignments.rider_id
       WHERE orders.id = $1`,
      [orderId]
    );
    assert.equal(completedState.rows[0].order_status, "DELIVERED");
    assert.equal(completedState.rows[0].payment_status, "PAID");
    assert.ok(completedState.rows[0].paid_at);
    assert.equal(completedState.rows[0].assignment_status, "COMPLETED");
    assert.ok(completedState.rows[0].ended_at);
    assert.equal(Number(completedState.rows[0].current_load), 0);

    const customerOrderResponse = await fetch(`${orderBaseUrl}/${orderId}`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(customerOrderResponse.status, 200);
    assert.equal((await customerOrderResponse.json()).data.paymentStatus, "PAID");

    const repeatedCompletion = await request(
      orderId, "complete", activeToken, { cashCollected: false }
    );
    assert.equal(repeatedCompletion.status, 409);
    const loadAfterRepeat = await appPool.query(
      "SELECT current_load FROM riders WHERE id = $1",
      [activeRiderId]
    );
    assert.equal(Number(loadAfterRepeat.rows[0].current_load), 0);

    const unpaidDeliveryOrderId = await createOrder(customerId);
    await processDispatch(
      unpaidDeliveryOrderId, "unpaid-delivery-" + randomUUID(), 1
    );
    const unpaidDeliveryOffer = await appPool.query(
      `SELECT id FROM dispatch_offers
       WHERE order_id = $1 AND rider_id = $2 AND status = 'PENDING'`,
      [unpaidDeliveryOrderId, activeRiderId]
    );
    assert.equal(unpaidDeliveryOffer.rowCount, 1);
    const unpaidDeliveryAccepted = await fetch(
      `${baseUrl}/offers/${unpaidDeliveryOffer.rows[0].id}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` }
      }
    );
    assert.equal(unpaidDeliveryAccepted.status, 200);
    assert.equal((await request(
      unpaidDeliveryOrderId, "pickup", activeToken
    )).status, 200);
    assert.equal((await request(
      unpaidDeliveryOrderId, "complete", activeToken, { cashCollected: false }
    )).status, 200);
    const unpaidDeliveryState = await appPool.query(
      "SELECT status, payment_status, paid_at FROM orders WHERE id = $1",
      [unpaidDeliveryOrderId]
    );
    assert.deepEqual(unpaidDeliveryState.rows[0], {
      status: "DELIVERED",
      payment_status: "PENDING",
      paid_at: null
    });

    const dispatchCancellationOrder = await createOrder(customerId);
    const otherCustomerCancellation = await cancelRequest(
      dispatchCancellationOrder, loginData.accessToken
    );
    assert.equal(otherCustomerCancellation.status, 404);
    const [dispatchRace, cancelledDuringDispatch] = await Promise.all([
      processDispatch(
        dispatchCancellationOrder, "cancel-dispatch-" + randomUUID(), 1
      ),
      cancelRequest(dispatchCancellationOrder, customerToken)
    ]);
    assert.ok(["OFFERS_CREATED", "SKIPPED"].includes(dispatchRace.result));
    assert.equal(cancelledDuringDispatch.status, 200);
    assert.equal(cancelledDuringDispatch.body.data.status, "CANCELLED");
    assert.equal((await appPool.query(
      "SELECT status FROM orders WHERE id = $1",
      [dispatchCancellationOrder]
    )).rows[0].status, "CANCELLED");
    const remainingPendingOffers = await appPool.query(
      `SELECT count(*) FROM dispatch_offers
       WHERE order_id = $1 AND status = 'PENDING'`,
      [dispatchCancellationOrder]
    );
    assert.equal(Number(remainingPendingOffers.rows[0].count), 0);
    assert.equal(
      (await cancelRequest(dispatchCancellationOrder, customerToken)).status,
      409
    );
    assert.equal(
      (await processDispatch(
        dispatchCancellationOrder, "after-cancel-" + randomUUID(), 1
      )).result,
      "SKIPPED"
    );

    const assignedCancellationOrder = await createOrder(customerId);
    await processDispatch(
      assignedCancellationOrder, "cancel-assigned-" + randomUUID(), 1
    );
    const assignedCancellationOffer = await appPool.query(
      `SELECT id FROM dispatch_offers
       WHERE order_id = $1 AND rider_id = $2 AND status = 'PENDING'`,
      [assignedCancellationOrder, activeRiderId]
    );
    const assignedCancellationAccept = await fetch(
      `${baseUrl}/offers/${assignedCancellationOffer.rows[0].id}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` }
      }
    );
    assert.equal(assignedCancellationAccept.status, 200);
    assert.equal(Number((await appPool.query(
      "SELECT current_load FROM riders WHERE id = $1",
      [activeRiderId]
    )).rows[0].current_load), 1);
    const cancelledAssignedOrder = await cancelRequest(
      assignedCancellationOrder, customerToken
    );
    assert.equal(cancelledAssignedOrder.status, 200);
    const cancelledAssignmentState = await appPool.query(
      `SELECT orders.status AS order_status,
              assignments.status AS assignment_status,
              assignments.ended_at,
              riders.current_load
       FROM orders
       JOIN assignments ON assignments.order_id = orders.id
       JOIN riders ON riders.id = assignments.rider_id
       WHERE orders.id = $1`,
      [assignedCancellationOrder]
    );
    assert.equal(cancelledAssignmentState.rows[0].order_status, "CANCELLED");
    assert.equal(cancelledAssignmentState.rows[0].assignment_status, "CANCELLED");
    assert.ok(cancelledAssignmentState.rows[0].ended_at);
    assert.equal(Number(cancelledAssignmentState.rows[0].current_load), 0);
    assert.equal(
      (await cancelRequest(assignedCancellationOrder, customerToken)).status,
      409
    );
    assert.equal(Number((await appPool.query(
      "SELECT current_load FROM riders WHERE id = $1",
      [activeRiderId]
    )).rows[0].current_load), 0);

    const secondOrderId = await createOrder(customerId);
    const secondEligible = await findEligibleRiders(secondOrderId);
    assert.deepEqual(
      secondEligible.map(rider => rider.rider_id),
      [activeRiderId]
    );
    await processDispatch(secondOrderId, "lifecycle-" + randomUUID(), 1);
    const secondOffer = await appPool.query(
      `SELECT id FROM dispatch_offers
       WHERE order_id = $1 AND rider_id = $2 AND status = 'PENDING'`,
      [secondOrderId, activeRiderId]
    );
    assert.equal(secondOffer.rowCount, 1);

    await appPool.query(
      "UPDATE users SET is_active = FALSE WHERE id = $1",
      [activeRiderId]
    );
    const inactiveAcceptance = await fetch(
      `${baseUrl}/offers/${secondOffer.rows[0].id}/accept`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${activeToken}` }
      }
    );
    assert.equal(inactiveAcceptance.status, 401);
    const inactiveResponse = await inactiveAcceptance.json();
    assert.equal(
      inactiveResponse.message,
      "Invalid or expired authentication token"
    );
    assert.equal(inactiveResponse.message.includes(activeRiderId), false);
    assert.equal(
      await acceptDispatchOffer(secondOffer.rows[0].id, activeRiderId),
      "RIDER_INACTIVE"
    );
    assert.equal(Number((await appPool.query(
      "SELECT count(*) FROM assignments WHERE order_id = $1",
      [secondOrderId]
    )).rows[0].count), 0);
    assert.equal((await appPool.query(
      "SELECT status FROM dispatch_offers WHERE id = $1",
      [secondOffer.rows[0].id]
    )).rows[0].status, "PENDING");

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
      }
    }
  }
});
