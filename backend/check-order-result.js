require("dotenv").config();
const { Pool } = require("pg");

const db = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  try {
    const result = await db.query(`
      SELECT
        o.id AS order_id,
        o.status,
        o.required_capacity,
        COUNT(DISTINCT oi.id) AS item_count,
        COUNT(DISTINCT ik.id) AS idempotency_record_count,
        BOOL_AND(ik.response_body IS NOT NULL) AS response_saved
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN idempotency_keys ik ON ik.order_id = o.id
      WHERE o.id = $1
      GROUP BY o.id
    `, ["2587fe78-eeb1-4cd8-b0ff-6e8046a6edbd"]);

    console.table(result.rows);
  } catch (error) {
    console.error(error);
  } finally {
    await db.end();
  }
}

main();