    process.exitCode = 1;
  })
  .finally(() => pool.end());
