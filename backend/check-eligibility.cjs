const { Client } = require("pg");

(async () => {
  const client = new Client({
    connectionString: process.env.DATABASE_URL
  });

  try {
    await client.connect();

    const result = await client.query(`
      SELECT
        current_database() AS database,
        current_schema() AS schema,
        u.email,
        u.is_active,
        r.availability_status,
        r.last_location_at,
        ROUND(
          EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - r.last_location_at)) / 60,
          2
        ) AS location_age_minutes,
        r.current_load,
        r.max_capacity,
        o.status AS order_status,
        o.required_capacity,
        (r.last_location_at >= CURRENT_TIMESTAMP - INTERVAL '60 seconds') AS location_fresh,
        (r.current_load + o.required_capacity <= r.max_capacity) AS capacity_ok
      FROM riders r
      JOIN users u ON u.id = r.id
      CROSS JOIN orders o
      WHERE u.email = 'smoke.rider@example.com'
        AND o.id = '4949e86a-b940-435b-b49b-cec85d50daca'
    `);

    console.table(result.rows);
  } finally {
    await client.end();
  }
})().catch(error => {
  console.error(error.message);
  process.exit(1);
});
