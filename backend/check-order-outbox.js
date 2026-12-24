require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const orderId = process.argv[2];

  if (!orderId) {
    throw new Error("Order ID argument is required");
  }

  const result = await pool.query(
    `SELECT
       o.id AS order_id,
       o.status AS order_status,
       ob.id AS outbox_id,
       ob.event_type,
       ob.status AS outbox_status,
       ob.payload,
       ob.attempts
     FROM orders o
     LEFT JOIN dispatch_outbox ob ON ob.order_id = o.id
     WHERE o.id = $1`,
    [orderId]
  );

  console.table(result.rows);

  const eventCount = result.rows.filter(
    row => row.outbox_id !== null
  ).length;

  console.log("Outbox event count:", eventCount);
  console.log(
    "Verification:",
    eventCount === 1 &&
    result.rows[0].event_type === "ORDER_CREATED" &&
    result.rows[0].payload.orderId === orderId
      ? "PASSED"
      : "FAILED"
  );
}

main()
  .catch(error => {
    console.error("Verification error:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
