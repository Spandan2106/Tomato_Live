const fs = require("fs");
const path = require("path");

  try {
    const migrationPath = path.join(
      __dirname,
      "database",
      "migrations",
      "002_dispatch_offers.sql"
    );

    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");

    console.log("Migration 002 applied successfully.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
