const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");

test("admin analytics returns database metrics and rejects non-admin access", {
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

  const schema = "analytics_test_" + randomUUID().replaceAll("-", "");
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
    process.env.JWT_SECRET = "analytics-test-" + randomUUID();
    appPool = require("../src/config/database").default;
    const { generateAccessToken } = require("../src/utils/jwt.utils");
    const adminRoutes = require("../src/routes/admin/admin.routes").default;
    const express = require("express");
    const app = express();
    app.use(express.json());
    app.use("/api/v1/admin", adminRoutes);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const createUser = async role => (
      await appPool.query(
        `INSERT INTO users(name, email, role)
         VALUES ('Test', $1, $2) RETURNING id`,
        [randomUUID() + "@example.test", role]
      )
    ).rows[0].id;

    const adminId = await createUser("ADMIN");
    const customerId = await createUser("CUSTOMER");
    const approvedRiderId = await createUser("RIDER");
    const pendingRiderId = await createUser("RIDER");
    const staleRiderId = await createUser("RIDER");
    await appPool.query(
      `INSERT INTO riders(id, availability_status, max_capacity, approved)
       VALUES ($1, 'AVAILABLE', 5, TRUE), ($2, 'AVAILABLE', 5, FALSE),
              ($3, 'AVAILABLE', 5, TRUE)`,
      [approvedRiderId, pendingRiderId, staleRiderId]
    );
    await appPool.query(
      `UPDATE riders SET latest_latitude=0, latest_longitude=0,
       last_location_at=clock_timestamp()
       WHERE id=$1`,
      [approvedRiderId]
    );
    await appPool.query(
      `UPDATE riders SET latest_latitude=0, latest_longitude=0,
       last_location_at=clock_timestamp()-INTERVAL '61 seconds'
       WHERE id=$1`,
      [staleRiderId]
    );
    await appPool.query(
      `INSERT INTO orders(
         customer_id, status, payment_status, payment_required, paid_at,
         required_capacity, total_amount,
         delivery_latitude, delivery_longitude
       )
       VALUES
         ($1, 'DELIVERED', 'PAID', FALSE, clock_timestamp(), 1, 120.50, 0, 0),
         ($1, 'CREATED', 'PENDING', FALSE, NULL, 1, 45.00, 0, 0),
         ($1, 'DELIVERED', 'PENDING', FALSE, NULL, 1, 80.00, 0, 0)`,
      [customerId]
    );

    const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/admin/analytics`;
    const unauthenticated = await fetch(baseUrl);
    assert.equal(unauthenticated.status, 401);

    const customerResponse = await fetch(baseUrl, {
      headers: {
        Authorization: `Bearer ${generateAccessToken({
          userId: customerId,
          role: "CUSTOMER"
        })}`
      }
    });
    assert.equal(customerResponse.status, 403);

    const response = await fetch(baseUrl, {
      headers: {
        Authorization: `Bearer ${generateAccessToken({
          userId: adminId,
          role: "ADMIN"
        })}`
      }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.deepEqual(body.data.summary, {
      totalOrders: 3,
      activeOrders: 1,
      deliveredOrders: 2,
      cancelledOrders: 0,
      deliveredOrderValue: "120.50",
      totalRiders: 3,
      approvedRiders: 2,
      availableRiders: 1
    });
    assert.deepEqual(body.data.ordersByStatus, [
      { status: "CREATED", count: 1 },
      { status: "DELIVERED", count: 2 }
    ]);

    const today = await appPool.query(
      "SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS date"
    );
    const todayRow = body.data.dailyOrders.find(
      row => row.date === today.rows[0].date
    );
    assert.deepEqual(todayRow, {
      date: today.rows[0].date,
      count: 3,
      orderValue: "245.50"
    });
    assert.equal(body.data.dailyOrders.length, 7);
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
