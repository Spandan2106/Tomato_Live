const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  try {
    const orderId = "d8deb315-3e07-47c3-b264-5e8dd0a6614e";

    const result = await pool.query(`
      SELECT
        o.status AS order_status,
        a.status AS assignment_status,
        a.assigned_capacity,
        a.ended_at,
        r.current_load,
        r.max_capacity,
        r.availability_status
      FROM orders o
      JOIN assignments a ON a.order_id = o.id
      JOIN riders r ON r.id = a.rider_id
      WHERE o.id = $1
    `, [orderId]);

    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
