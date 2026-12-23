require("dotenv").config();
const pool = require("./dist/config/database").default;

async function main() {
  try {
    const result = await pool.query(`
      SELECT
        r.id AS rider_id,
        r.availability_status,
        r.latest_latitude,
        r.latest_longitude,
        r.last_location_at,
        COUNT(rl.id)::int AS location_history_count
      FROM riders r
      LEFT JOIN rider_locations rl ON rl.rider_id = r.id
      WHERE r.id = $1
      GROUP BY r.id
    `, [process.argv[2]]);

    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
