require("dotenv").config();

const { Pool } = require("pg");
const db = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  try {
    const result = await db.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      AND table_name IN ('orders', 'order_items', 'idempotency_keys')
      ORDER BY table_name, ordinal_position
    `);

    console.table(result.rows);
  } catch (error) {
    console.error(error);
  } finally {
    await db.end();
  }
}

main();
