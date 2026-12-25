const { Client } = require("pg");

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });

  try {
    await client.connect();

    const result = await client.query(`
      SELECT
        o.status AS order_status,
        COUNT(DISTINCT d.id) AS dispatch_attempts,
        COUNT(DISTINCT CASE WHEN d.status = 'NO_RIDER' THEN d.id END) AS no_rider_attempts,
        COUNT(DISTINCT CASE WHEN x.event_type = 'ORDER_REDISPATCH' THEN x.id END) AS redispatch_events,
        COUNT(DISTINCT CASE WHEN x.event_type = 'ORDER_REDISPATCH'
          AND x.published_at IS NULL THEN x.id END) AS unpublished_retries
      FROM orders o
      LEFT JOIN dispatch_attempts d ON d.order_id = o.id
      LEFT JOIN dispatch_outbox x ON x.order_id = o.id
      WHERE o.id = '4949e86a-b940-435b-b49b-cec85d50daca'
      GROUP BY o.status
    `);

    console.table(result.rows);
  } finally {
    await client.end();
  }
})().catch(error => {
  console.error(error.message);
  process.exit(1);
});
