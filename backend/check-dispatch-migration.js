require("dotenv").config();

main()
  .catch(console.error)
  .finally(() => pool.end());
