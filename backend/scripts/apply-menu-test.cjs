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
