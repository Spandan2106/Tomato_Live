
<div align="center">

# 🔌 Tomato Live — API Documentation

**Complete REST, Webhook, SSE Live-Tracking, and AI Support Reference.**

[![Base Auth](https://img.shields.io/badge/Auth_&_Users-/api/v1-3B82F6?style=for-the-badge)](#2--authentication--users)
[![Base Core](https://img.shields.io/badge/Orders_&_Riders-/api-10B981?style=for-the-badge)](#4--orders)
[![Format](https://img.shields.io/badge/Format-JSON_&_SSE-8B5CF6?style=for-the-badge)](#1--conventions)
[![Transport](https://img.shields.io/badge/Transport-HTTPS-F59E0B?style=for-the-badge)](#)
[![Status](https://img.shields.io/badge/Status-Implemented_Routes-22C55E?style=for-the-badge)](#)

[Conventions](#1--conventions) • [Auth & Users](#2--authentication--users) • [Health](#3--health-checks) • [Orders](#4--orders) • [Payments](#41--payments-webhook) • [Riders](#5--riders) • [SSE Tracking](#6--live-tracking-sse) • [AI Support](#61--ai-customer-support) • [Analytics](#7--admin-analytics)

</div>

---

## 1. 📐 Conventions

| Standard | Specification |
| :--- | :--- |
| **Base Paths** | `/api/v1` for auth/user/admin routes; `/api` for order, rider, payment, tracking, and support routes |
| **Transport & Format** | `HTTPS` in deployment; `application/json` for standard routes; `text/event-stream` for SSE |
| **Timestamps & IDs** | ISO 8601 UTC timestamps; UUIDs for all resource identifiers |
| **Authentication** | Protected routes require `Authorization: Bearer <access-token>` |
| **Security & Errors** | Appropriate HTTP status codes returned; stack traces and raw DB errors are never exposed |

**Standard Error Payload:**

```json
{
  "success": false,
  "message": "A concise error description"
}
```

---

## 2. 🔐 Authentication & Users

> **🛡️ Rate Limits:** Login is limited to **20 requests / 15 min** per API process/IP; registration is limited to **8 requests / 15 min** per API process/IP (in-memory store, not shared across instances).

### `POST /api/v1/auth/register`

Registers a `CUSTOMER`. Public `RIDER` and `ADMIN` registration is strictly rejected.

- **Password Policy:** Minimum `8` characters and maximum `72` UTF-8 bytes.

### `POST /api/v1/auth/login`

Accepts `email` and `password`. Successful registration or login returns the user object and an access token inside `data`.

- ⚠️ **Security Note:** Never log access tokens or place them in URL query strings.

### `GET /api/v1/users/me`

Returns the active authenticated user's profile. Inactive users are rejected by authentication middleware.

### 🛠️ Operator & Evaluator Provisioning

- **Operator CLI (`npm run provision:user`):** Run after database migrations to create a `RIDER` or `ADMIN`, approve an existing rider, or reset an existing rider's password (hidden input). Public registration cannot grant `ADMIN` privileges.
- Newly provisioned riders start **approved** but `OFFLINE`—they must log in, submit a fresh location, and switch to `AVAILABLE` before receiving dispatch offers.
- Riders created prior to **migration `009`** remain unapproved until explicitly reviewed and approved.

### `POST /api/eval/actors`

Evaluator-only actor provisioning. Returns `404` unless `EVAL_ENABLED=true` is set on the API process (requires migration `011_restaurant_actor_role.sql`).

- **Limits:** Non-negative integer counts capped at **10 per role** and **20 total**. Does not create administrators.
- **Riders:** Require valid `near.lat` / `near.lng` coordinates and a positive `rider_capacity` (max 3 decimal places). Initialized active, approved, `AVAILABLE`, capacity-limited, and pinned with a fresh location at the requested coordinates.
- **Tokens:** Returns standard 1-day signed JWTs (passwordless). Never log or publish returned tokens.

```json
{
  "riders": [{ "id": "<uuid>", "token": "<signed token>", "capacity": 2 }],
  "restaurants": [{ "id": "<uuid>", "token": "<signed token>" }],
  "customers": [{ "id": "<uuid>", "token": "<signed token>" }]
}
```

---

## 3. 🩺 Health Checks

| Endpoint | Behavior & Readiness Scope |
| --- | --- |
| `GET /health` | **Liveness probe:** Returns `200` while the API process is serving requests. |
| `GET /health/db` | **Database probe:** Checks PostgreSQL connectivity (`503` on failure). Does **not** check Redis. |
| `GET /health/ready` | **Dependency probe:** Checks both PostgreSQL and Redis connectivity (`503` if either fails). Does **not** verify background workers (outbox publisher, dispatch worker, or offer expiration worker). |

---

## 4. 📦 Orders

### `POST /api/orders`

Creates an order for the authenticated customer. Requires the `Idempotency-Key` header.

```json
{
  "deliveryLatitude": 22.5726,
  "deliveryLongitude": 88.3639,
  "items": [
    { "menuItemId": "<menu-item-uuid>", "quantity": 2 }
  ]
}
```

- **Initial State:** `status = CREATED`, `paymentStatus = PENDING`, and `paymentRequired = false` (pay-later default).
- **Transactional Guarantees:** The order, idempotency response, and `ORDER_CREATED` outbox event commit atomically—allowing dispatch without waiting for payment.
- **Idempotency:** Replaying the same key + payload returns the original response; reusing a key with a different payload returns `409`.
- **Response:** Returns `id`, `status`, `paymentStatus`, and `totalAmount` at the top level alongside the `data` object.

### `GET /api/orders/:id`

Retrieves order details strictly for its owning authenticated customer.

### `POST /api/orders/:id/cancel`

Cancels the customer's order while in `CREATED`, `READY_FOR_DISPATCH`, or `ASSIGNED` (pre-pickup).

- Cancels pending offers, terminates active assignments, and releases assigned rider capacity in **one PostgreSQL transaction**.
- Returns `409` if already picked up or cancelled; returns `404` for unknown or non-owned orders.

### `POST /api/orders/:id/status`

Compatibility route for the assigned authenticated rider.

- Accepts only `{"status":"PICKED_UP"}` or `{"status":"DELIVERED"}` (with optional `cashCollected: boolean` on delivery).
- Enforces the exact same transactional lifecycle rules as dedicated rider pickup/completion routes (cannot bypass offer acceptance or skip pickup).

---

## 4.1 💳 Payments Webhook

### `POST /api/payments/webhook`

Receives signed payment provider events (`payment.succeeded`, `payment.failed`) and updates payment/order state transactionally. Requires migration `012_payments_and_webhooks.sql` and `PAYMENT_WEBHOOK_SECRET`.

**Required Header & Signature Verification:**

```text
X-Signature: t=<unix_seconds>,v1=<hex_hmac_sha256>
```

- Computed as `HMAC-SHA256` over `<timestamp>.<raw_request_body>` using `PAYMENT_WEBHOOK_SECRET` and verified via `crypto.timingSafeEqual` on raw request bytes prior to JSON parsing.
- Missing, malformed, invalid, or out-of-window timestamps (`PAYMENT_WEBHOOK_TOLERANCE_SECONDS`, default `300s`) return `401`.

**Request Payload:**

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

**Processing Rules:**

- **Idempotency & Validation:** `id` must be 1–255 chars (duplicate ID + same payload returns `200` with `"duplicate": true`; different payload returns `409`). `data.order_id` must exist (`404` if missing). `data.amount` must be a positive number (max 2 decimals) matching `orders.total_amount` (`409` on mismatch).
- **`payment.succeeded`:** Inserts a `SUCCEEDED` payment record, sets `payment_status = 'PAID'` and `paid_at`, transitions `CREATED` orders to `READY_FOR_DISPATCH`, ensures `ORDER_CREATED` exists in `dispatch_outbox`, and marks the webhook `PROCESSED` atomically. Pay-later orders already past `CREATED` record payment without altering order status.
- **Prepaid vs. Pay-Later & COD:**
  - Orders with `payment_required = TRUE` cannot be dispatched, offered, or accepted until `payment_status = 'PAID'`.
  - New customer orders default to `payment_required = FALSE` (`PENDING` until paid). Pre-migration orders beyond `CREATED` are marked `payment_required = FALSE` in migration `012`.
  - **Cash on Delivery (COD):** Remains `PENDING` at pickup. Sending `{"cashCollected":true}` at delivery sets `payment_status = 'PAID'` and `paid_at` without fabricating online payment/webhook rows.
- **`payment.failed`:** Records `FAILED` payment and sets `orders.payment_status = 'FAILED'` while keeping `CREATED` orders in `CREATED`. Never downgrades an already-paid order.
- **Conflicts:** Cancelled orders or duplicate distinct `payment.succeeded` events for paid orders return `409`.

**Success Response (`200`):**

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

---

## 5. 🛵 Riders

> **🔑 Authorization:** All rider endpoints require an active, approved `RIDER` account (`403` if pending approval). Dispatch candidate selection and offer acceptance re-verify approval directly in PostgreSQL.

### `POST /api/riders/location` *(Alias: `POST /api/riders/:id/location`)*

Submits the authenticated rider's latest coordinates. Out-of-order older timestamps return `409`; timestamps `> 30s` in the future are rejected.

```json
{
  "latitude": 22.5726,
  "longitude": 88.3639,
  "recordedAt": "2026-12-21T10:00:00.000Z"
}
```

### `PATCH /api/riders/availability`

Toggles rider status between `AVAILABLE` and `OFFLINE`.

- Riders with active work cannot go `OFFLINE`; riders at full capacity cannot become `AVAILABLE`.
- Going `AVAILABLE` requires a location update `<= 60s` old, and immediately queues deduplicated redispatch events for eligible unassigned orders (including those whose bounded retry rounds were exhausted).

### `PATCH /api/riders/capacity`

Updates `maxCapacity` (must be positive, max 3 decimal places, and `>=` current active load).

### `GET /api/riders/offers` *(Alias: `GET /api/riders/:id/offers`)*

Lists unexpired pending dispatch offers for the authenticated rider.

### `POST /api/riders/offers/:offerId/accept` *(Alias: `POST /api/riders/:id/offers/:offerId/accept`)*

Transactionally accepts a pending offer after rechecking account status, offer expiry, order state, location freshness, and available rider capacity.

### `POST /api/riders/orders/:orderId/pickup`

Transitions an `ASSIGNED` order to `PICKED_UP` (assigned rider only).

### `POST /api/riders/orders/:orderId/complete`

Completes a `PICKED_UP` order: closes the assignment (`ended_at`), sets order status to `DELIVERED`, and releases rider capacity atomically.

- Pass `{"cashCollected":true}` when cash was collected on COD orders to mark payment `PAID`. Duplicate completions return `409`.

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

---

## 6. 📡 Live Tracking (SSE)

### `GET /api/orders/:id/track`

Opens a real-time Server-Sent Events stream for an order owned by the authenticated `CUSTOMER` (`403` for non-customers; `404` for unknown/non-owned orders).

> **💡 Client Implementation Note:** Browser `EventSource` cannot attach `Authorization: Bearer <token>` headers. Use a `fetch`-based stream reader instead—never pass tokens in the URL.

**Stream Headers:**

```text
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no
```

**Event Frame (`snapshot` & `tracking`):**

```text
event: snapshot
data: {"orderId":"order-uuid","status":"ASSIGNED","assignedRider":{"id":"rider-uuid","name":"Rider","availabilityStatus":"AVAILABLE","location":{"latitude":22.57,"longitude":88.36,"recordedAt":"2026-12-25T10:00:00.000Z"}},"etaMinutes":12,"etaMethod":"straight_line_approximate","averageSpeedKmh":25}
```

- **Stale / Missing Data:** If unassigned or if rider coordinates are missing, invalid, or `> 60s` old, `assignedRider` / `location` and `etaMinutes` resolve to `null`.
- **ETA Formula:** Straight-line Haversine distance divided by `TRACKING_AVERAGE_SPEED_KMH` (default `25` km/h), rounded up to whole minutes (not traffic- or route-aware).
- **Polling & Lifecycle:** Polls subscribed orders in a single batched query every `2.5s`, emitting `tracking` events only on state/location changes. Sends `: keepalive` heartbeats every `15s`. Caps at **100 streams per process** and **5 per customer** (`429` when exceeded), auto-closes after **30 minutes**, and emits a final `complete` event upon `DELIVERED` or `CANCELLED`. Reconnects receive a fresh snapshot (`Last-Event-ID` replay is not supported).

---

## 6.1 🤖 AI Customer Support

### `POST /api/support/ask`

Authenticated `CUSTOMER` endpoint (`403` for other roles; rate-limited to **20 requests/min** per API process/IP) that answers delivery, location, delay, and ETA questions using verified PostgreSQL state passed to the Gemini API (`@google/genai` Interactions API, default `gemini-helium`, `store: false`).

**Request Body:**

```json
{
  "orderId": "order-uuid",
  "question": "Why is my order late?"
}
```

- `orderId` (`order_id` alias supported) is optional—defaults to the customer's most recent order (`404` if unknown/non-owned).
- `question` is required, trimmed, non-empty, and `<= 1000` characters.

**Success Response (`200`):**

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

**Supported Delay Reason Codes (`data.delayReason.code`):**

`NONE` • `ORDER_CANCELLED` • `PAYMENT_PENDING` • `PAYMENT_FAILED` • `DISPATCH_FAILURE` • `NO_ELIGIBLE_RIDER` • `AWAITING_RIDER_ACCEPTANCE` • `OFFER_EXPIRED_REDISPATCHING` • `RIDER_LOCATION_UNAVAILABLE` • `RIDER_LOCATION_STALE` • `EXTENDED_PICKUP_WAIT` • `EXTENDED_DELIVERY_WAIT` • `DISPATCH_PENDING` • `UNKNOWN`

**Endpoint-Specific Errors:**

- `400`: Invalid JSON, malformed UUID, conflicting `orderId`/`order_id`, or invalid `question`.
- `401` / `403` / `404`: Auth failure, non-customer role, or order not found.
- `429`: Endpoint rate limit or Gemini API quota exceeded.
- `502` / `503`: Gemini upstream failure or missing/invalid `GEMINI_API_KEY` (never returns fabricated fallback answers).

---

## 7. 📊 Admin Analytics

### `GET /api/v1/admin/analytics`

Requires an authenticated `ADMIN` account. Aggregates order and fleet metrics directly from PostgreSQL:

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

- `dailyOrders` covers a 7-calendar-day window through the current database date.
- `deliveredOrderValue` sums only `DELIVERED` orders with `payment_status = 'PAID'`, whereas daily `orderValue` reflects gross placed order value regardless of status.

---

## 8. 🚦 HTTP Status & Error Codes

| Status | Meaning |
| --- | --- |
| `200` | Request succeeded |
| `201` | Resource created |
| `400` | Invalid request payload or parameters |
| `401` | Authentication required or invalid signature/token |
| `403` | Authenticated, but lacking required role or approval |
| `404` | Resource not found (or hidden due to ownership rules) |
| `409` | State conflict, expired offer conflict, or idempotency collision |
| `410` | Offer expired |
| `429` | Rate limit or active stream quota exceeded |
| `500` | Unexpected server error |
| `503` | Required dependency or API secret unavailable |

---

## 9. ⚙️ Remaining Operational Decisions

- **Capacity Units:** Abstract rider/order capacity units must be finalized with the frontend/domain model.
- **ETA Tuning:** Configure `TRACKING_AVERAGE_SPEED_KMH` per deployment (ETA remains straight-line and approximate).
- **SSE Replay:** Event history replay and `Last-Event-ID` cursors are not implemented; reconnects receive a fresh snapshot.
- **CORS & Proxy:** Configure `CORS_ORIGINS` (comma-separated allowlist; disabled if empty) and `TRUST_PROXY_HOPS` (default `0`) for accurate client IP rate limiting behind proxies.
- **Payment Webhooks:** Set `PAYMENT_WEBHOOK_SECRET` (`503` if unset) and optional `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` (default `300`).
- **AI Support Config:** Set `GEMINI_API_KEY` (`503` if unset), plus optional `GEMINI_MODEL` (default `gemini-helium`), `PICKUP_DELAY_THRESHOLD_MINUTES` (default `15`), and `DELIVERY_DELAY_THRESHOLD_MINUTES` (default `30`).
- **Infrastructure Secrets:** Ensure PostgreSQL, Redis, and JWT signing secrets are configured in the production environment.
```
