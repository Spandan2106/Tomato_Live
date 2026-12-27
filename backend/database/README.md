# Tomato Live database

PostgreSQL is the durable source of truth. SQL migrations live in
`migrations/` and are applied in numeric filename order.

## Migrations

For a **new, empty database**, apply each migration exactly once in order:

```text
001_initial_schema.sql
002_dispatch_offers.sql
003_dispatch_outbox.sql
004_dispatch_redispatch.sql
005_order_idempotency.sql
006_dispatch_job_failures.sql
007_user_password_hash.sql
008_dispatch_offer_expiry_index.sql
009_rider_approval.sql
010_menu_pricing.sql
011_restaurant_actor_role.sql
012_payments_and_webhooks.sql
013_pay_later_default.sql
```

From PowerShell in `backend`, with `DATABASE_URL` set to the intended database:

```powershell
Get-ChildItem .\database\migrations\*.sql |
  Sort-Object Name |
  ForEach-Object {
    psql $env:DATABASE_URL --set=ON_ERROR_STOP=1 --file $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($_.Name)" }
  }
```

This repository does not yet include a migration-history table or automatic
migration runner. Record applied versions in the deployment change record.
Never rerun `001` against a populated database. For an installation already at
`008`, apply `009_rider_approval.sql` once. Verify the target database name
before applying any migration, and take an appropriate backup for operational
deployments.

Migration `009` permits the `ADMIN` role and adds `riders.approved` defaulting
to false for both existing and new rows. Review existing rider identities and
approve only authorized accounts through the operator provisioning command.
Migration `011` permits the evaluator-only `RESTAURANT` actor role.
Migration `012` adds `orders.payment_status`, `orders.paid_at`, and
`orders.payment_required` (default `TRUE`), creates `payments` and
`payment_webhook_events`, marks only pre-payment orders already beyond
`CREATED` (`READY_FOR_DISPATCH`, `ASSIGNED`, `PICKED_UP`, `DELIVERED`) with
no payment record as `payment_required = FALSE` (leaving `payment_status =
'PENDING'` and `paid_at = NULL`), validates `orders_paid_at_check` and
`orders_paid_before_dispatch_ck`, and adds the
`orders_payment_required_immutable` trigger so new or active orders cannot
disable `payment_required` after creation. Migration `013` changes the default
to `FALSE` for newly inserted orders without changing existing orders. The
order-creation flow also explicitly sets `payment_required = FALSE` for new
pay-later orders. Pre-existing `CREATED` orders retain their stored payment
requirement.

For an existing installation already at migration `012`, apply only
`013_pay_later_default.sql`, once, after verifying the target database and
preparing an appropriate backup.

## Testing safety

Database integration tests require `TEST_DATABASE_URL` and reject database
names other than `tomato_live_test`. They create a random isolated schema and
drop that schema during cleanup. Do not point the variable at the main
`tomato_live` database.

## Assignment invariants

Assignment acceptance locks the order and rider, checks approval, account
activity, offer expiry, location freshness and remaining capacity, then writes
the assignment and load update in one transaction. The partial unique index on
`assignments(order_id)` prevents multiple active assignments. Cancellation
before pickup and delivery completion release the recorded assigned capacity
transactionally.
