const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  try {
    const result = await pool.query(`
      SELECT
        u.email,
        u.is_active,
        r.availability_status,
        ROUND(EXTRACT(EPOCH FROM (
          CURRENT_TIMESTAMP - r.last_location_at
        )) / 60, 2) AS location_age_minutes,
        r.current_load,
        r.max_capacity
      FROM riders r
      JOIN users u ON u.id = r.id
      WHERE u.email = 'smoke.rider2@example.com'
    `);

    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
