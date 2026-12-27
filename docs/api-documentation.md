# Tomato Live — API Documentation

**Base paths:** `/api/v1` for auth/user routes; `/api` for order/rider routes.  
**Transport:** HTTPS in deployment  
**Format:** JSON for normal API requests/responses; `text/event-stream` for SSE  
**Status:** Documents the implemented API routes

## 1. Conventions

- Use ISO 8601 UTC timestamps.
- Use UUIDs for resource identifiers.
- Protected routes use `Authorization: Bearer <access-token>`.
- Validation and operation errors use this shape:

```json
{
  "success": false,
  "message": "A concise error description"
}
```

- Return appropriate HTTP status codes.
- Do not expose stack traces or internal database errors.

## 2. Authentication and users

### `POST /api/v1/auth/register`

Registers a `CUSTOMER`. Public `RIDER` and `ADMIN` registration is rejected.
Passwords must contain at least eight characters and no more than 72 UTF-8
bytes.

### `POST /api/v1/auth/login`

Accepts `email` and `password`. Successful registration/login returns the user
and an access token in `data`; do not log or place the token in a URL.

### `GET /api/v1/users/me`

Returns the active authenticated user's profile. Inactive users are rejected by
authentication middleware.

Rider and administrator accounts are provisioned by a trusted operator using
`npm run provision:user` after the database migrations have been applied. The
command creates a rider/admin, approves an existing rider, or resets an
existing rider's password; password input is hidden. New riders are approved but offline; the rider must
log in, submit a fresh location, and choose `AVAILABLE` before dispatch
eligibility. Riders present before migration 009 remain unapproved until
explicitly reviewed and approved. Public account registration cannot grant
`ADMIN` privileges.

### `POST /api/eval/actors`

Evaluator-only actor provisioning. The route returns `404` unless the API
process has `EVAL_ENABLED=true`. Apply migration `011_restaurant_actor_role.sql`
first. Counts are non-negative integers capped at 10 per role and 20 total.
When riders are requested, provide valid `near.lat`/`near.lng` coordinates and
a positive `rider_capacity` with at most three decimal places. Provisioned
riders are active, approved, `AVAILABLE`, capacity-limited, and initialized at
the requested coordinates with a fresh location. Restaurants and customers
use their respective user roles. The endpoint does not create administrators.

The response contains role-specific `id` and signed `token` values; rider
objects also contain `capacity`. Tokens use the normal one-day JWT
authentication path. Evaluator actors are token-authenticated and have no
password set; never log or publish the returned tokens.

```json
{
  "riders": [{ "id": "<uuid>", "token": "<signed token>", "capacity": 2 }],
  "restaurants": [{ "id": "<uuid>", "token": "<signed token>" }],
  "customers": [{ "id": "<uuid>", "token": "<signed token>" }]
}
```

Login is limited to 20 requests per 15 minutes per API process/IP; registration
is limited to 8 per 15 minutes per API process/IP. The limiter uses the
in-memory default store, so its counts are not shared across API instances.

## 3. Health

### `GET /health`

Liveness endpoint; returns `200` while the API process is serving requests.

### `GET /health/db`

Checks PostgreSQL connectivity and returns `503` if the query fails. It does not
check Redis.

### `GET /health/ready`

Checks PostgreSQL and Redis connectivity and returns `503` if either check
fails. It does not prove that the outbox publisher, dispatch worker or offer
expiration worker is running.

## 4. Orders

### `POST /api/orders`

creates an order for the authenticated customer. `Idempotency-Key` is required.
The request uses `deliveryLatitude`, `deliveryLongitude`, and a non-empty
`items` array containing menu item IDs:

```json
{
  "deliveryLatitude": 22.5726,
  "deliveryLongitude": 88.3639,
  "items": [
    { "menuItemId": "<menu-item-uuid>", "quantity": 2 }
  ]
}
```

The initial status is `CREATED`, `paymentStatus` is `PENDING`, and
`paymentRequired` is `false` for new customer orders (pay later). The order,
idempotency response, and `ORDER_CREATED` dispatch outbox event commit together;
the outbox publisher and dispatch worker can process the order without marking
it paid. Repeating the same key and payload replays the original response;
reusing the key with a different payload returns `409`. The response includes
`id`, `status`, `paymentStatus`, and `totalAmount` at the top level as well as
the existing `data` object.

### `GET /api/orders/:id`

Retrieves an order only for its owning authenticated customer.

### `POST /api/orders/:id/cancel`

Cancels the authenticated customer's order while it is `CREATED`,
`READY_FOR_DISPATCH`, or `ASSIGNED` (before pickup). Pending offers are cancelled;
an active assignment is cancelled and its assigned capacity is released in the
same transaction. A request after pickup or to an already-cancelled order
returns `409`. Unknown and non-owned orders return the same `404`.

### `POST /api/orders/:id/status`

Compatibility route for the assigned authenticated rider. Accepts only
`{"status":"PICKED_UP"}` or `{"status":"DELIVERED"}`, with optional
`cashCollected: boolean` on delivery, and uses the same
transactional assignment lifecycle checks as the dedicated rider pickup and
completion routes. Delivery must follow pickup; this route cannot assign an
order or bypass offer acceptance.

## 4.1 Payments webhook

### `POST /api/payments/webhook`

Receives signed payment status events from the payment provider and updates
payment/order state transactionally. Apply migration
`012_payments_and_webhooks.sql` and configure `PAYMENT_WEBHOOK_SECRET` in the
API environment before enabling this endpoint.

Required header:

```text
X-Signature: t=<unix_seconds>,v1=<hex_hmac_sha256>
```

The signature is computed as HMAC-SHA256 over the exact wire payload bytes
`<timestamp>.<raw_request_body>` using `PAYMENT_WEBHOOK_SECRET` and verified
with timing-safe comparison (`crypto.timingSafeEqual`). The route uses raw byte
parsing before JSON parsing so signatures are never checked against a
re-serialized body. Requests with missing, malformed, invalid, or stale/future
timestamps outside `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` (default `300`) are
rejected with `401`.

Request body (`Content-Type: application/json`):

```json
{
  "id": "event-id",
  "type": "payment.succeeded",
  "data": {
    "order_id": "order-uuid",
    "amount": 159
  }
}
```

Supported event types: `payment.succeeded` and `payment.failed`.

- `id` must be a non-empty string (1–255 characters). Duplicate event IDs with
  the same normalized payload return `200` with `"duplicate": true` without
  reapplying state changes. Reusing an event ID with a different payload returns
  `409`.
- `data.order_id` must be a valid UUID matching an existing order (`404` if
  missing).
- `data.amount` must be a positive finite number with at most two decimal places
  and must exactly match the stored `orders.total_amount` (`409` on mismatch or
  missing order total).
- On `payment.succeeded` for an unpaid `CREATED` order, the server inserts a
  `SUCCEEDED` record into `payments`, sets `orders.payment_status = 'PAID'`,
  sets `orders.paid_at`, transitions `orders.status` to `READY_FOR_DISPATCH`,
  ensures the `ORDER_CREATED` row exists in `dispatch_outbox`, and marks the
  webhook event `PROCESSED` in one PostgreSQL transaction. New pay-later orders
  already have that outbox row from order creation; the insert is idempotent.
  For an unpaid pay-later order already past `CREATED`, payment is recorded
  without changing its current order status.
- Orders with `payment_required = TRUE` (such as pre-existing `CREATED` orders
  or orders explicitly placed on a prepaid flow) cannot be dispatched,
  selected as dispatch candidates, listed as pending rider offers, or accepted
  by riders before `payment_status = 'PAID'`. New customer orders use
  `payment_required = FALSE` and remain `PENDING` until payment is collected.
  Pre-migration orders already beyond `CREATED` are marked
  `payment_required = FALSE` during migration `012` so their lifecycle updates
  continue without fabricating `PAID` records.
- Cash on Delivery orders remain `PENDING` at pickup. The assigned rider may
  confirm cash collection with `{"cashCollected":true}` when completing delivery;
  only a successful delivery transaction then sets `payment_status = 'PAID'`
  and `paid_at`. Omitting the field or sending `false` leaves payment pending.
  COD settlement updates the order and does not fabricate an online payment or
  webhook record.
- On `payment.failed` for an unpaid `CREATED` order, the server records a
  `FAILED` payment and sets `orders.payment_status = 'FAILED'` while keeping
  `orders.status = 'CREATED'`. A pay-later order already past `CREATED` keeps
  its current order status. A later `payment.failed` event never downgrades an
  already-paid order.
- Cancelled orders return `409`; a second distinct `payment.succeeded` event
  for an already-paid order returns `409`.

Success response:

```json
{
  "success": true,
  "message": "Payment processed and order queued for dispatch",
  "duplicate": false,
  "data": {
    "eventId": "event-id",
    "orderId": "order-uuid",
    "orderStatus": "READY_FOR_DISPATCH",
    "paymentStatus": "PAID",
    "amount": 159
  }
}
```

## 5. Riders

All rider routes require an active, approved authenticated `RIDER` account.
Pending approval receives `403`. Dispatch candidate selection and offer
acceptance independently recheck rider approval in PostgreSQL.

### `POST /api/riders/location`

Submit the authenticated rider's latest location. Older out-of-order locations
return `409`; timestamps more than 30 seconds in the future are rejected.

Request:

```json
{
  "latitude": 22.5726,
  "longitude": 88.3639,
  "recordedAt": "2026-12-21T10:00:00.000Z"
}
```

Success response:

```json
{
  "success": true,
  "message": "Rider location updated successfully"
}
```

The evaluator-compatible `POST /api/riders/:id/location` form is also
available. Its path ID must match the authenticated rider.

### `PATCH /api/riders/availability`

Sets availability to `AVAILABLE` or `OFFLINE`.

Request:

```json
{
  "status": "AVAILABLE"
}
```

Riders with active work cannot go offline; a full rider cannot become available.
Going available requires a location no more than 60 seconds old. The rider
dashboard submits a fresh location before going online and starts location
sharing after the availability update succeeds. Setting availability to
available queues deduplicated redispatch events for eligible orders that have
no pending or accepted offers, including orders whose bounded no-rider retry
rounds were exhausted.

### `PATCH /api/riders/capacity`

Updates `maxCapacity`; values must be positive with at most three decimal
places, and cannot be lower than current load.

### `GET /api/riders/offers`

Lists unexpired pending offers for the authenticated rider.
`GET /api/riders/:id/offers` is an evaluator-compatible alias and requires the
path ID to match the authenticated rider.

### `POST /api/riders/offers/:offerId/accept`

Accepts a pending offer. The server rechecks account activity, offer expiry,
order state, rider availability/location freshness and capacity transactionally.
`POST /api/riders/:id/offers/:offerId/accept` is an evaluator-compatible alias
with the same identity check and transaction.

### `POST /api/riders/orders/:orderId/pickup`

Only the assigned rider can transition an `ASSIGNED` order to `PICKED_UP`.

### `POST /api/riders/orders/:orderId/complete`

Only the assigned rider can complete a `PICKED_UP` order. This completes the
assignment, sets `ended_at`, changes the order to `DELIVERED`, and releases the
assigned capacity atomically. Send `{"cashCollected":true}` only when cash was
actually collected; for a COD order, the same transaction then sets payment to
`PAID`. Omitted or false confirmation leaves payment pending. A duplicate
completion returns `409` without a second load decrement or payment update.

Successful pickup/completion responses include the order ID and resulting
status. For example, completion returns:

```json
{
  "success": true,
  "message": "Order completed and rider capacity released",
  "data": {
    "orderId": "order-uuid",
    "status": "DELIVERED"
  }
}
```

## 6. Tracking

### `GET /api/orders/:id/track`

Open an SSE stream for an order owned by the authenticated customer. Send the
access token in the `Authorization: Bearer <token>` header. The endpoint returns
the same `404 Order not found` response for an unknown order and an order owned
by another customer. A non-customer role receives `403`.

Browser `EventSource` cannot set a Bearer header. Use a fetch-based streaming
client that sends the `Authorization` header and parses SSE frames; do not put
access tokens in the URL. Reconnect by opening a new authenticated fetch stream;
the first event is a current snapshot.

Response content type:

```text
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no
```

The initial `snapshot` event and subsequent `tracking` events use this shape:

```text
event: snapshot
data: {"orderId":"order-uuid","status":"ASSIGNED","assignedRider":{"id":"rider-uuid","name":"Rider","availabilityStatus":"AVAILABLE","location":{"latitude":22.57,"longitude":88.36,"recordedAt":"2026-12-25T10:00:00.000Z"}},"etaMinutes":12,"etaMethod":"straight_line_approximate","averageSpeedKmh":25}

```

When the order is unassigned, or the rider location is missing, invalid, or
older than 60 seconds, `assignedRider` or its `location` is `null` as
applicable and `etaMinutes` is `null`.

ETA is an approximate straight-line estimate: Haversine distance divided by
`TRACKING_AVERAGE_SPEED_KMH` (default `25` km/h), rounded up to whole minutes.
It is not route- or traffic-aware.

The server sends a `tracking` event only when order status, assigned rider, or
the rider's latest usable location changes. It polls subscribed orders in one
batched query per API process every 2.5 seconds and does not hold a database
connection for the lifetime of a stream. Heartbeats are SSE comments
(`: keepalive`) every 15 seconds. Streams are limited to 100 per API process and
five per customer; excess requests receive `429`. Each stream closes after 30
minutes. `DELIVERED` and `CANCELLED` orders receive a final `complete` event and
the stream closes.

Reconnects receive a fresh snapshot; event history replay and `Last-Event-ID`
are not supported.

## 6.1 AI customer support

### `POST /api/support/ask`

Requires an authenticated `CUSTOMER` account (`Authorization: Bearer <token>`).
Non-customer roles receive `403`. Rate limited to 20 requests per minute per API
process/IP.

Answers questions such as order location, delay reasons, current delivery
status, and estimated delivery time using verified PostgreSQL order, payment,
assignment, rider location, dispatch, and ETA facts passed to the Gemini API
(`@google/genai` Interactions API, default model `gemini-helium`, `store: false`).

Request body:

```json
{
  "orderId": "order-uuid",
  "question": "Why is my order late?"
}
```

- `orderId` (or alias `order_id`) is optional. When provided, it must be a valid
  UUID belonging to the authenticated customer; unknown and non-owned orders
  return the same `404 Order not found` response. When omitted, the customer's
  most recent order is used.
- `question` is required, trimmed, non-empty, and at most 1000 characters.

Success response (`200`):

```json
{
  "success": true,
  "data": {
    "orderId": "order-uuid",
    "answer": "Your order is assigned to a rider, but their last location update is older than 60 seconds so live ETA is currently unavailable.",
    "status": "ASSIGNED",
    "paymentStatus": "PAID",
    "delayReason": {
      "code": "RIDER_LOCATION_STALE",
      "isDelayed": true,
      "summary": "A rider is assigned, but the rider's last location update is stale (older than 60 seconds), so live ETA is currently unavailable.",
      "evidence": [
        "order.status=ASSIGNED",
        "rider.locationFreshness=STALE",
        "rider.locationAgeSeconds=180"
      ]
    },
    "tracking": {
      "orderId": "order-uuid",
      "status": "ASSIGNED",
      "assignedRider": {
        "id": "rider-uuid",
        "name": "Rider",
        "availabilityStatus": "OFFLINE (stale location)",
        "location": null
      },
      "etaMinutes": null,
      "etaMethod": "straight_line_approximate",
      "averageSpeedKmh": 25
    },
    "unavailableFields": [
      "riderLocation",
      "etaMinutes",
      "promisedDeliveryTime"
    ],
    "model": "gemini-helium"
  }
}
```

Delay reason codes (`data.delayReason.code`): `NONE`, `ORDER_CANCELLED`,
`PAYMENT_PENDING`, `PAYMENT_FAILED`, `DISPATCH_FAILURE`, `NO_ELIGIBLE_RIDER`,
`AWAITING_RIDER_ACCEPTANCE`, `OFFER_EXPIRED_REDISPATCHING`,
`RIDER_LOCATION_UNAVAILABLE`, `RIDER_LOCATION_STALE`, `EXTENDED_PICKUP_WAIT`,
`EXTENDED_DELIVERY_WAIT`, `DISPATCH_PENDING`, `UNKNOWN`.

Error handling:
- `400`: invalid JSON payload, bad UUID, conflicting `orderId`/`order_id`, or
  missing/oversized `question`.
- `401` / `403`: missing/invalid token or non-customer role.
- `404`: unknown or non-owned order (or customer has no orders when `orderId`
  is omitted).
- `429`: support endpoint rate limit or Gemini API quota limit.
- `502`: Gemini upstream error or empty model response.
- `503`: `GEMINI_API_KEY` is missing or rejected by Gemini. No fabricated or
  fallback AI answer is returned on failure.

## 7. Admin analytics

### `GET /api/v1/admin/analytics`

Requires an authenticated `ADMIN` account. The response is calculated from
PostgreSQL order and rider records:

```json
{
  "success": true,
  "data": {
    "summary": {
      "totalOrders": 42,
      "activeOrders": 7,
      "deliveredOrders": 31,
      "cancelledOrders": 4,
      "deliveredOrderValue": "12345.00",
      "totalRiders": 12,
      "approvedRiders": 9,
      "availableRiders": 5
    },
    "ordersByStatus": [
      { "status": "DELIVERED", "count": 31 }
    ],
    "dailyOrders": [
      { "date": "2026-12-26", "count": 6, "orderValue": "1299.00" }
    ]
  }
}
```

`dailyOrders` includes seven calendar days through the current database date.
`deliveredOrderValue` sums only delivered orders with `payment_status = 'PAID'`.
Daily `orderValue` remains the gross value of orders placed on each date,
regardless of status or payment; it is not a net-revenue figure.

## 8. Status and error codes

| HTTP status | Meaning |
|---|---|
| 200 | Request succeeded |
| 201 | Resource created |
| 400 | Invalid request |
| 401 | Authentication required |
| 403 | Authenticated but not authorized |
| 404 | Resource not found |
| 409 | State conflict, expired offer conflict, or idempotency conflict |
| 410 | Offer expired |
| 429 | Rate limit exceeded |
| 500 | Unexpected server error |
| 503 | Required dependency unavailable |

## 9. Remaining operational decisions

- The abstract capacity unit must be agreed with the frontend/domain model.
- `TRACKING_AVERAGE_SPEED_KMH` should be configured for the deployment; ETA remains straight-line and approximate.
- SSE event replay and reconnect cursor strategy are not implemented; reconnects receive a current snapshot.
- Set `CORS_ORIGINS` to a comma-separated allowlist of browser origins. If it is
  unset or empty, cross-origin browser access is disabled.
- `TRUST_PROXY_HOPS` defaults to `0`; configure it for the known deployment
  proxy chain so IP-based rate limiting sees client addresses correctly.
- Set `PAYMENT_WEBHOOK_SECRET` on the API service to verify
  `POST /api/payments/webhook` signatures (returns `503` if unset).
- `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` defaults to `300` seconds for webhook
  replay protection.
- Set `GEMINI_API_KEY` on the API service to enable `POST /api/support/ask`
  (returns `503` if unset). Optional: `GEMINI_MODEL` (default `gemini-helium`),
  `PICKUP_DELAY_THRESHOLD_MINUTES` (default `15`), and
  `DELIVERY_DELAY_THRESHOLD_MINUTES` (default `30`).
- Database and Redis endpoints and authentication secrets must be configured
  in the deployment environment.
