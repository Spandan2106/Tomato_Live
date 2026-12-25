const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Client, Pool } = require("pg");

test("tracking lookup only returns orders to their owning customer", {
  skip: !process.env.TEST_DATABASE_URL &&
    "Set TEST_DATABASE_URL to a disposable PostgreSQL database"
}, async () => {
  const url = process.env.TEST_DATABASE_URL;
  const schema = "tracking_test_" + randomUUID().replaceAll("-", "");
  const isolatedUrl = new URL(url);
  if (!["postgres:", "postgresql:"].includes(isolatedUrl.protocol)) {
    throw new Error("TEST_DATABASE_URL must be a PostgreSQL URL");
  }
  if (decodeURIComponent(isolatedUrl.pathname.replace(/^\/+/, "")) !== "tomato_live_test") {
    throw new Error("TEST_DATABASE_URL must point to tomato_live_test");
  }

  const options = `-c search_path=${schema},public`;
  isolatedUrl.searchParams.set("options", options);
  const probe = new Client({ connectionString: isolatedUrl.toString() });
  assert.equal(probe.getStartupConf().options, options);

  const admin = new Pool({ connectionString: url });
  let client;
  let trackingPool;
  let schemaCreated = false;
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

    process.env.DATABASE_URL = isolatedUrl.toString();
    trackingPool = require("../src/config/database").default;
    const { getTrackingOrders } = require(
      "../src/repositories/orders/order-tracking.repository"
    );
    const { trackOrderController } = require(
      "../src/controllers/orders/order-tracking.controller"
    );
    const currentSchema = await trackingPool.query(
      "SELECT current_schema() AS name"
    );
    assert.equal(currentSchema.rows[0].name, schema);

    const owner = (await trackingPool.query(
      "INSERT INTO users(name,email,role) VALUES ('Owner','owner@example.test','CUSTOMER') RETURNING id"
    )).rows[0].id;
    const otherCustomer = (await trackingPool.query(
      "INSERT INTO users(name,email,role) VALUES ('Other','other@example.test','CUSTOMER') RETURNING id"
    )).rows[0].id;
    const orderId = (await trackingPool.query(
      `INSERT INTO orders(customer_id,required_capacity,delivery_latitude,delivery_longitude)
       VALUES ($1,1,0,0) RETURNING id`,
      [owner]
    )).rows[0].id;

    const owned = await getTrackingOrders([{ orderId, customerId: owner }]);
    const notOwned = await getTrackingOrders([
      { orderId, customerId: otherCustomer }
    ]);

    assert.equal(owned.length, 1);
    assert.equal(owned[0].order_id, orderId);
    assert.equal(owned[0].order_status, "CREATED");
    assert.equal(owned[0].rider_id, null);
    assert.deepEqual(notOwned, []);

    const invokeTrackController = async requestedOrderId => {
      const response = {
        statusCode: 200,
        body: undefined,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(body) {
          this.body = body;
          return this;
        }
      };
      await trackOrderController({
        params: { id: requestedOrderId },
        user: { id: otherCustomer }
      }, response);
      return response;
    };
    const nonOwnedResponse = await invokeTrackController(orderId);
    const missingResponse = await invokeTrackController(randomUUID());
    assert.equal(nonOwnedResponse.statusCode, 404);
    assert.deepEqual(nonOwnedResponse.body, missingResponse.body);
  } finally {
    try {
      if (trackingPool) {
        await trackingPool.end();
      }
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
