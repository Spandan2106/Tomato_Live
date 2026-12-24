
main()
  .catch(console.error)
  .finally(() => pool.end());
