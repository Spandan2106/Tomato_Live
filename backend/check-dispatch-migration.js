require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const tables = await pool.query(`
    SELECT to_regclass('public.dispatch_offers') AS table_name
  `);

  const indexes = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE tablename = 'dispatch_offers'
    ORDER BY indexname
  `);

  console.log("Table:");
  console.table(tables.rows);

  console.log("Indexes:");
  console.table(indexes.rows);
}

main()
  .catch(console.error)
  .finally(() => pool.end());
