require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const table = await pool.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'dispatch_outbox'
    ORDER BY ordinal_position
  `);

  const indexes = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE tablename = 'dispatch_outbox'
    ORDER BY indexname
  `);

  console.log("Outbox columns:");
  console.table(table.rows);

  console.log("Outbox indexes:");
  console.table(indexes.rows);
}

main()
  .catch(console.error)
  .finally(() => pool.end());
