require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const result = await pool.query(`
    SELECT
      to_regclass('public.dispatch_offers') AS dispatch_offers_table,
      to_regclass('public.dispatch_attempts') AS dispatch_attempts_table,
      to_regclass('public.assignments') AS assignments_table
  `);

  console.table(result.rows);
}

main()
  .catch(console.error)
  .finally(() => pool.end());
