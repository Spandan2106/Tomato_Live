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
command creates a rider/admin or approves an existing rider; new-account
password input is hidden. New riders are approved but offline; the rider must
log in, submit a fresh location, and choose `AVAILABLE` before dispatch
eligibility. Riders present before migration 009 remain unapproved until
explicitly reviewed and approved. Public account registration cannot grant
`ADMIN` privileges.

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

Creates an order for the authenticated customer. `Idempotency-Key` is required.
The request uses `deliveryLatitude`, `deliveryLongitude`, and a non-empty
`items` array:

```json
{
  "deliveryLatitude": 22.5726,
  "deliveryLongitude": 88.3639,
  "items": [
    { "name": "Meal box", "quantity": 2, "capacityUnits": 2 }
  ]
}
```

The initial status is `CREATED`. The order, idempotency response and
`ORDER_CREATED` outbox event commit together; dispatch is automatically
published by the background publisher. Repeating the same key and payload
replays the original response; reusing the key with a different payload
returns `409`.

### `GET /api/orders/:id`

Retrieves an order only for its owning authenticated customer.

### `POST /api/orders/:id/cancel`

Cancels the authenticated customer's order while it is `CREATED`,
`READY_FOR_DISPATCH`, or `ASSIGNED` (before pickup). Pending offers are cancelled;
an active assignment is cancelled and its assigned capacity is released in the
same transaction. A request after pickup or to an already-cancelled order
returns `409`. Unknown and non-owned orders return the same `404`.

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

### `PATCH /api/riders/availability`

Sets availability to `AVAILABLE` or `OFFLINE`.

Request:

```json
{
  "status": "AVAILABLE"
}
```

Riders with active work cannot go offline; a full rider cannot become available.

### `PATCH /api/riders/capacity`

Updates `maxCapacity`; values must be positive with at most three decimal
places, and cannot be lower than current load.

### `GET /api/riders/offers`

Lists unexpired pending offers for the authenticated rider.

### `POST /api/riders/offers/:offerId/accept`

Accepts a pending offer. The server rechecks account activity, offer expiry,
order state, rider availability/location freshness and capacity transactionally.

### `POST /api/riders/orders/:orderId/pickup`

Only the assigned rider can transition an `ASSIGNED` order to `PICKED_UP`.

### `POST /api/riders/orders/:orderId/complete`

Only the assigned rider can complete a `PICKED_UP` order. This completes the
assignment, sets `ended_at`, changes the order to `DELIVERED`, and releases the
assigned capacity atomically. A duplicate completion returns `409` without a
second load decrement.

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
older than five minutes, `assignedRider` or its `location` is `null` as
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

## 7. Status and error codes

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

## 8. Remaining operational decisions

- The abstract capacity unit must be agreed with the frontend/domain model.
- `TRACKING_AVERAGE_SPEED_KMH` should be configured for the deployment; ETA remains straight-line and approximate.
- SSE event replay and reconnect cursor strategy are not implemented; reconnects receive a current snapshot.
- Set `CORS_ORIGINS` to a comma-separated allowlist of browser origins. If it is
  unset or empty, cross-origin browser access is disabled.
- `TRUST_PROXY_HOPS` defaults to `0`; configure it for the known deployment
  proxy chain so IP-based rate limiting sees client addresses correctly.
- Database and Redis endpoints and authentication secrets must be configured
  in the deployment environment.
