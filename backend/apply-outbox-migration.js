main()
  .catch((error) => {
    console.error("Migration failed:", error.message);
  .finally(() => pool.end());
