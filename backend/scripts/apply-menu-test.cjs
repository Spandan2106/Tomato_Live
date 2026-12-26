const { Client } = require("pg");
const { readFileSync } = require("node:fs");
const path = require("node:path");

async function main() {
  let url;
  try { url = new URL(process.env.TEST_DATABASE_URL); } catch {
    throw new Error("Set TEST_DATABASE_URL to the isolated test database.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      decodeURIComponent(url.pathname) !== "/tomato_live_test") {
    throw new Error("TEST_DATABASE_URL must identify tomato_live_test.");
  }
  const client = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query("SELECT current_database() AS db");
    if (result.rows[0].db !== "tomato_live_test") {
      throw new Error("Connected database is not the test database.");
    }
    const sql = readFileSync(path.join(__dirname, "../database/migrations/010_menu_pricing.sql"), "utf8");
    await client.query(sql);
    console.log("Menu migration applied to tomato_live_test.");
  } finally {
    await client.end();
  }
}

main().catch(error => {
  // Do not print connection details.
  console.error("Test migration failed.", error.code ? `Database code: ${error.code}` : "");
  process.exitCode = 1;
});
