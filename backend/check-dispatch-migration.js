require("dotenv").config();
const { Pool } = require("pg");

main()
  .catch(console.error)
  .finally(() => pool.end());
