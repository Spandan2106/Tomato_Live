require("dotenv").config();
const fs = require("fs");
const path = require("path");
main()
  .catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
