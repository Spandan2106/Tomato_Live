require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

async function main() {
    const columns = await pool.query(`
        SELECT column_name, data_type,
               character_maximum_length, is_nullable
        FROM information_schema.columns
        WHERE table_name = 'idempotency_keys'
        ORDER BY ordinal_position
    `);

    console.log("COLUMNS");
    console.table(columns.rows);

    const constraints = await pool.query(`
        SELECT conname, contype,
               pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conrelid = 'idempotency_keys'::regclass
        ORDER BY conname
    `);

    console.log("CONSTRAINTS");
    console.table(constraints.rows);
}

main()
    .catch(error => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
