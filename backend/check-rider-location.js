  } finally {
    await pool.end();
  }
}

main().catch(console.error);
