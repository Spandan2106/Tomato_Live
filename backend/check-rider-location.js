    `, [process.argv[2]]);

    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
