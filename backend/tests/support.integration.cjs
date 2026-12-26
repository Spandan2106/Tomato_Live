const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");
const jwt = require("jsonwebtoken");

test("support endpoint enforces customer auth, ownership isolation, and loads real PostgreSQL facts", {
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

  const schema = "support_test_" + randomUUID().replaceAll("-", "");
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
  const previousGeminiApiKey = process.env.GEMINI_API_KEY;

  try {
    client = await admin.connect();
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

    const jwtSecret = "support-jwt-" + randomUUID();
    process.env.DATABASE_URL = databaseUrl.toString();
    process.env.JWT_SECRET = jwtSecret;
    delete process.env.GEMINI_API_KEY;

    delete require.cache[require.resolve("../src/config/database")];
    appPool = require("../src/config/database").default;
    const {
      getSupportOrderFacts
    } = require("../src/repositories/support/support.repository");

    const express = require("express");
    const app = express();
    app.use(express.json({ limit: "100kb" }));
    app.use("/api/support", require("../src/routes/support/support.routes").default);

    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const askUrl = `http://127.0.0.1:${server.address().port}/api/support/ask`;

    const createUser = async (role, name) => (
      await appPool.query(
        `INSERT INTO users(name, email, role) VALUES ($1, $2, $3) RETURNING id`,
        [name, randomUUID() + "@example.test", role]
      )
    ).rows[0].id;

    const customerA = await createUser("CUSTOMER", "Customer A");
    const customerB = await createUser("CUSTOMER", "Customer B");
    const riderId = await createUser("RIDER", "Rider One");
    await appPool.query(
      `INSERT INTO riders(id, availability_status, max_capacity, approved,
        latest_latitude, latest_longitude, last_location_at)
       VALUES ($1, 'AVAILABLE', 5, TRUE, 22.5800, 88.3700, clock_timestamp())`,
      [riderId]
    );

    const tokenFor = (sub, role) =>
      jwt.sign({ userId: sub, role }, jwtSecret, { expiresIn: "1h" });

    const unpaidOrderId = (await appPool.query(
      `INSERT INTO orders(customer_id, status, payment_status, payment_required,
        required_capacity, total_amount, delivery_latitude, delivery_longitude)
       VALUES ($1, 'CREATED', 'PENDING', TRUE, 2, 159.00, 22.5726, 88.3639)
       RETURNING id`,
      [customerA]
    )).rows[0].id;

    const assignedOrderId = (await appPool.query(
      `INSERT INTO orders(customer_id, status, payment_status, payment_required,
        paid_at, required_capacity, total_amount, delivery_latitude, delivery_longitude)
       VALUES ($1, 'ASSIGNED', 'PAID', TRUE, clock_timestamp(), 2, 159.00, 22.5726, 88.3639)
       RETURNING id`,
      [customerA]
    )).rows[0].id;
    await appPool.query(
      `INSERT INTO assignments(order_id, rider_id, status, assigned_capacity)
       VALUES ($1, $2, 'ACTIVE', 2)`,
      [assignedOrderId, riderId]
    );

    // Real DB facts load accurately and enforce customer ownership.
    const unpaidFacts = await getSupportOrderFacts(unpaidOrderId, customerA);
    assert.equal(unpaidFacts.delay.code, "PAYMENT_PENDING");
    assert.equal(unpaidFacts.tracking.etaMinutes, null);

    const assignedFacts = await getSupportOrderFacts(assignedOrderId, customerA);
    assert.equal(assignedFacts.delay.code, "NONE");
    assert.equal(assignedFacts.tracking.assignedRider.name, "Rider One");
    assert.equal(typeof assignedFacts.tracking.etaMinutes, "number");

    assert.equal(await getSupportOrderFacts(assignedOrderId, customerB), null);

    // Unauthenticated -> 401
    const unauth = await fetch(askUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Where is my order?" })
    });
    assert.equal(unauth.status, 401);

    // Non-customer -> 403
    const riderDenied = await fetch(askUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenFor(riderId, "RIDER")}`
      },
      body: JSON.stringify({ question: "Where is my order?" })
    });
    assert.equal(riderDenied.status, 403);

    // Invalid body -> 400
    const badReq = await fetch(askUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenFor(customerA, "CUSTOMER")}`
      },
      body: JSON.stringify({ question: "   " })
    });
    assert.equal(badReq.status, 400);

    // Non-owned order -> 404
    const otherOrder = await fetch(askUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenFor(customerB, "CUSTOMER")}`
      },
      body: JSON.stringify({ orderId: assignedOrderId, question: "Where is my order?" })
    });
    assert.equal(otherOrder.status, 404);

    // Owned order with missing GEMINI_API_KEY -> 503 (never fabricates AI response)
    const noKey = await fetch(askUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenFor(customerA, "CUSTOMER")}`
      },
      body: JSON.stringify({ orderId: assignedOrderId, question: "What is my ETA?" })
    });
    assert.equal(noKey.status, 503);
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
        if (previousGeminiApiKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousGeminiApiKey;
      }
    }
  }
});

