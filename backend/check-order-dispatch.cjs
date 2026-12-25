const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  try {
    const orderId = "d8deb315-3e07-47c3-b264-5e8dd0a6614e";

    const order = await pool.query(`
      SELECT id, status, required_capacity
      FROM orders
      WHERE id = $1
    `, [orderId]);

    const offers = await pool.query(`
      SELECT *
      FROM dispatch_offers
      WHERE order_id = $1
      ORDER BY created_at DESC
    `, [orderId]);

    const assignments = await pool.query(`
      SELECT *
      FROM assignments
      WHERE order_id = $1
    `, [orderId]);

    console.log("\nORDER:");
    console.table(order.rows);

    console.log("\nOFFERS:");
    console.table(offers.rows);

    console.log("\nASSIGNMENTS:");
    console.table(assignments.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
