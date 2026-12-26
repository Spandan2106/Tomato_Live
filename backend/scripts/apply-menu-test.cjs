  } finally {
    await client.end();
  }
}

main().catch(error => {
  // Do not print connection details.
  console.error("Test migration failed.", error.code ? `Database code: ${error.code}` : "");
  process.exitCode = 1;
});
