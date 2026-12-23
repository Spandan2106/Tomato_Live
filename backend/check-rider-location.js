        r.latest_longitude,
        r.last_location_at,
        COUNT(rl.id)::int AS location_history_count
      FROM riders r
      LEFT JOIN rider_locations rl ON rl.rider_id = r.id
      WHERE r.id = $1
      GROUP BY r.id
    `, [process.argv[2]]);

    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
