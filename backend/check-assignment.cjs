const { Client } = require("pg");
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await c.connect();
    const r = await c.query(`
      SELECT status, COUNT(*)::int AS total
      FROM assignments
      WHERE order_id = '4949e86a-b940-435b-b49b-cec85d50daca'
      GROUP BY status
    `);
    console.table(r.rows);
  } finally {
    await c.end();
  }
})().catch(e => { console.error(e.message); process.exit(1); });
