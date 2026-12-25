# Tomato Live database foundation

The PostgreSQL migration in `migrations/001_initial_schema.sql` creates the durable foundation for Phase 1. PostgreSQL is the source of truth; Redis and BullMQ are not required to apply this migration.

## Apply the migration

Set `DATABASE_URL` to a PostgreSQL connection string, then run:

```bash
psql "$DATABASE_URL" --set=ON_ERROR_STOP=1 --file=backend/database/migrations/001_initial_schema.sql
```

On PowerShell, the equivalent is:

```powershell
psql $env:DATABASE_URL --set=ON_ERROR_STOP=1 --file=backend/database/migrations/001_initial_schema.sql
```

The migration is transactional. If any statement fails, PostgreSQL rolls back the migration.

## Verify the schema

```sql
\dt
\d+ users
\d+ riders
\d+ orders
\d+ assignments

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

SELECT conrelid::regclass AS table_name, conname, contype, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY conrelid::regclass::text, conname;
```

## Assignment transaction contract

Future dispatch code must run the assignment decision in one transaction. It should lock the order first and the candidate rider second using `SELECT ... FOR UPDATE`, re-check that the order is `READY_FOR_DISPATCH`, re-check rider availability and capacity, insert the `ACTIVE` assignment, increment `riders.current_load`, and update the order to `ASSIGNED` before committing. The partial unique index on `assignments(order_id)` is the final database guard against duplicate active assignments.

transactionally.
