require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
});
main()
  .catch(console.error)
  .finally(() => pool.end());
