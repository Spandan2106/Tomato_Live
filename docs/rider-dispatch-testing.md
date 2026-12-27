# Rider dispatch smoke test

## Reuse an existing rider for frontend login

Existing rider passwords cannot be recovered from their password hashes. The
trusted CLI can safely replace one without creating another rider account.
For example, `rider.test@example.com` is an existing active, approved rider
with no current load:

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run build
npm run provision:user
```

At the prompts, enter the existing rider email, choose
`RESET_RIDER_PASSWORD`, then enter and confirm a password. Password input is
hidden and is not printed by the tool. Do not select `CREATE_RIDER` for this
test. If an account is not approved, run the command again with
`APPROVE_RIDER`, or use the authenticated Admin → Rider management page.

Start the web app and API as described below, then:

1. Open `http://localhost:5173/login` and sign in with the rider email and the
   password just set in the hidden prompt. Login routes riders to `/rider`.
2. Allow browser location access. Select **Go online**; the rider page submits
   a location before changing availability and starts automatic updates.
   Keep the page open and location sharing active; dispatch requires a
   location no more than 60 seconds old.
3. In a separate customer session, place an order for a delivery address near
   the rider. New orders use pay-later: their payment status remains `PENDING`
   and dispatch is queued without marking them paid. The current menu's Veg
   Burger uses 2 capacity units. The rider needs enough unused capacity for
   the order.
4. Open **Delivery offers** or wait for the page's polling refresh. Select
   **Accept offer**. An assignment is created only after the backend accepts
   the rider's offer.
5. In the customer session, open the order to verify its `ASSIGNED` state,
   assigned rider and live tracking. Keep the rider location fresh for current
   coordinates and ETA.

The existing backend does not provide offer rejection. Offers expire and are
redispatched through the existing expiration worker.

## Start the application

Run each command in its own PowerShell terminal. The API and workers load
`backend/.env` themselves; do not print or copy its values.

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run dev
```

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run worker:publisher
```

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run worker:dispatch
```

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run worker:expiration
```

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live
npm run dev
```

Confirm `http://localhost:5000/health/ready` returns PostgreSQL and Redis as
`ok`. That endpoint does not confirm worker health; keep all three worker
terminals running and inspect their logs.

## Evaluator actors

Apply `backend/database/migrations/011_restaurant_actor_role.sql` to the
intended application database before using evaluator actors. Confirm the
target database name before applying the migration; it only expands the user
role constraint to include `RESTAURANT`.

The endpoint is disabled unless `EVAL_ENABLED` is exactly `true`. To run the
API with it enabled for a local evaluator session, set the variable in the API
terminal before starting the API:

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
$env:EVAL_ENABLED = "true"
npm run dev
```

Then call `POST http://localhost:5000/api/eval/actors` with the contract
request. Keep the returned bearer tokens private. Evaluator actors have no
password; use their returned tokens with the API. For manual password-based
browser testing, reset an existing rider password as described above rather
than creating another rider.

## Dispatch eligibility checklist

- Rider account is active and approved.
- Rider is `AVAILABLE`, has unused capacity, and has sent a location within
  the last 60 seconds.
- Rider is near the order; candidates are ordered by PostgreSQL's Haversine
  distance calculation.
- API, outbox publisher, dispatch worker and offer expiration worker are
  running and PostgreSQL/Redis are reachable.
- The order is `READY_FOR_DISPATCH`; offers expire after 30 seconds.
- The rider accepts the offer. Dispatch does not assign merely because an
  offer was created.

For integration tests, set `TEST_DATABASE_URL` only to the disposable
`tomato_live_test` database. The test suites reject other database names and
create/drop isolated schemas there.
