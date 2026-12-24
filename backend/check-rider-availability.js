require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const riderId = process.argv[2];

  const result = await pool.query(
    `SELECT id, availability_status, current_load, max_capacity
     FROM riders
     WHERE id = $1`,
    [riderId]
  );

  console.table(result.rows);
  await pool.end();
}

main().catch(async error => {
  console.error(error.message);
  await pool.end();
  process.exit(1);
});
