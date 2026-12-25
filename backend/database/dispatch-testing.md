# Dispatch integration testing

Use a disposable PostgreSQL database and a dedicated Redis instance. Apply migrations 001 through 005 in order, then configure the backend environment for those instances. Migration 005 supplies the idempotency table referenced by order creation when it is absent. Existing installations should confirm their table matches the order repository before deploying.

## Automated PostgreSQL checks

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database with permission to create schemas, then run `npm run test:dispatch` from `backend`. The test creates and removes a randomly named schema. It exercises order creation, concurrent dispatch and acceptance, capacity contention, expiration, and the shared retry limit. Without the variable it reports a skipped test. PostgreSQL 13 or newer is required for built-in `gen_random_uuid()`.

## End-to-end manual checks

Start the API, publisher, dispatch worker and expiration worker in separate PowerShell terminals using the commands in the project handoff. Use a customer session and two rider sessions from the test environment. Give both riders fresh locations and sufficient capacity using the rider endpoints.

1. Create an order with `POST /api/orders`, a unique `Idempotency-Key`, and a body containing `deliveryLatitude`, `deliveryLongitude`, and `items` with `name`, `quantity` and `capacityUnits`. Record its ID.
2. Inspect `dispatch_outbox` for its `ORDER_CREATED` row changing from `PENDING` to `PUBLISHED`. Check the publisher and worker output.
3. Fetch `GET /api/riders/offers` for both riders. Check expiry times, distance ordering in the dispatch candidate selection, and the order's `READY_FOR_DISPATCH` status.
4. Submit `POST /api/riders/offers/:offerId/accept` for one rider. Check the order is `ASSIGNED`, exactly one `ACTIVE` assignment exists, the rider load increased by the required capacity, and availability becomes `BUSY` when full. Check other pending offers became `CANCELLED`.
5. Create another order and submit both acceptance requests concurrently. Verify only one succeeds and only one active assignment exists. Repeat dispatch for the same order and verify no duplicate assignment or pending offer is created.
6. Create two orders competing for a rider with insufficient combined capacity. Accept concurrently and verify the total load stays within `max_capacity`.
7. Create an order and let its offers expire. Check `EXPIRED` rows and a new `ORDER_REDISPATCH` event. Verify the next round is published and processed.
8. Make riders unavailable and allow retries to run. Count all `ORDER_REDISPATCH` rows for that order, including the expired-offer round. The count must stop at five and the order must remain `READY_FOR_DISPATCH`. Check the worker's stop message.
9. Interrupt and restart the publisher and dispatch worker in the test environment. Check that pending outbox rows recover, repeated jobs do not duplicate offers, and interrupted attempts do not remain `STARTED` indefinitely.

Useful inspection queries, substituting the test order UUID for `<order-id>`:

```sql
SELECT id, status, required_capacity FROM orders WHERE id = '<order-id>';
SELECT event_type, status, attempts, payload FROM dispatch_outbox
 WHERE order_id = '<order-id>' ORDER BY created_at;
SELECT id, rider_id, status, expires_at FROM dispatch_offers
 WHERE order_id = '<order-id>' ORDER BY created_at;
SELECT rider_id, status, assigned_capacity FROM assignments
 WHERE order_id = '<order-id>';
SELECT r.id, r.current_load, r.max_capacity, r.availability_status
 FROM riders r JOIN assignments a ON a.rider_id = r.id
 WHERE a.order_id = '<order-id>';
SELECT job_id, attempt_number, status, reason, completed_at FROM dispatch_attempts
 WHERE order_id = '<order-id>' ORDER BY started_at;
```powershell
npm run test:dispatch
npm run test:lifecycle
npm run test:tracking
```

The tracking unit tests do not require PostgreSQL. Integration tests report
themselves as skipped when `TEST_DATABASE_URL` is unset. Do not set it to the
main `tomato_live` database.
