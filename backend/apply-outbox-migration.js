require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const check = await client.query(
      "SELECT to_regclass('public.dispatch_outbox') AS table_name"
    );

    if (check.rows[0].table_name) {
      console.log("dispatch_outbox already exists. Skipping migration.");
      await client.query("ROLLBACK");
      return;
    }

    const migrationPath = path.join(
    client.release();
  }
}

main()
  .catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
