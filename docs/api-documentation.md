# Tomato Live — API Contract (Initial Draft)

**Base path:** `/api/v1`  
**Transport:** HTTPS in deployment  
**Format:** JSON for normal API requests/responses; `text/event-stream` for SSE  
**Status:** Contract draft — response fields may be refined during implementation

## 1. Conventions

- Use ISO 8601 UTC timestamps.
- Use UUIDs for resource identifiers.
- Validate all inputs.
- Return appropriate HTTP status codes.
- Do not expose stack traces or internal database errors.
- Protected endpoints require authentication and resource-level authorization. The exact authentication mechanism is still to be selected.

Suggested error shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is invalid",
    "details": []
  }
}
```

## 2. Health

### `GET /health`

Returns application and dependency health. The implementation should distinguish liveness from readiness if needed.

Example:

```json
{
  "status": "ok",
  "services": {
    "api": "ok",
    "postgresql": "ok",
    "redis": "ok"
  }
}
```

## 3. Orders

### `POST /orders`

Create an order.

Example request:

```json
{
  "items": [
    {
      "name": "Meal box",
      "quantity": 2,
      "capacityUnits": 2
    }
  ],
  "deliveryLocation": {
    "latitude": 22.5726,
    "longitude": 88.3639
  }
}
```

Example response (`201 Created`):

```json
{
  "data": {
    "id": "order-uuid",
    "status": "READY_FOR_DISPATCH",
    "createdAt": "2026-12-21T10:00:00.000Z"
  }
}
```

The sample coordinates are illustrative only. The actual order model and capacity unit must be agreed before implementation.

### `GET /orders/:orderId`

Retrieve an order and its current status. A customer must only be able to retrieve an order they are authorized to access.

### `POST /orders/:orderId/dispatch`

Request dispatch for an eligible order. The API should enqueue a dispatch job and return an accepted response; it should not claim a rider has been assigned until the worker commits the assignment.

Example response (`202 Accepted`):

```json
{
  "data": {
    "orderId": "order-uuid",
    "dispatchStatus": "QUEUED"
  }
}
```

Repeated requests must be idempotent or safely deduplicated.

## 4. Riders

### `PATCH /riders/me/location`

Submit the authenticated rider's latest location.

Example request:

```json
{
  "latitude": 22.5726,
  "longitude": 88.3639,
  "recordedAt": "2026-12-21T10:00:00.000Z"
}
```

Example response:

```json
{
  "data": {
    "accepted": true,
    "receivedAt": "2026-12-21T10:00:01.000Z"
  }
}
```

Reject invalid coordinates and apply a policy for stale or out-of-order updates.

### `PATCH /riders/me/availability`

Update the authenticated rider's availability.

Example request:

```json
{
  "availabilityStatus": "AVAILABLE"
}
```

The backend must prevent a rider from becoming available in a way that violates active assignment/capacity rules.

### `GET /riders/me`

Retrieve the authenticated rider's profile and current operational state.

## 5. Tracking

### `GET /orders/:orderId/track`

Open an SSE stream for an order the customer is authorized to track.

Response content type:

```text
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive
```

Illustrative event:

```text
event: tracking
data: {"orderId":"order-uuid","status":"ASSIGNED","riderLocation":{"latitude":22.57,"longitude":88.36},"etaSeconds":480}

```

The server should send the current snapshot when the stream opens, then send updates when relevant data changes. The client should reconnect after a dropped connection. The server must re-check authorization when establishing the stream.

## 6. Status and error codes

| HTTP status | Meaning |
|---|---|
| 200 | Request succeeded |
| 201 | Resource created |
| 202 | Background processing accepted |
| 400 | Invalid request |
| 401 | Authentication required |
| 403 | Authenticated but not authorized |
| 404 | Resource not found |
| 409 | State conflict, such as an order that cannot be dispatched |
| 422 | Valid JSON but business-rule validation failed |
| 429 | Rate limit exceeded |
| 500 | Unexpected server error |
| 503 | Required dependency unavailable |

## 7. Contract decisions still to finalize

- Authentication and token/session mechanism.
- Whether dispatch is triggered automatically when an order becomes ready, manually through the dispatch endpoint, or both.
- Exact order status values and allowed transitions.
- Whether rider APIs use `/riders/me` or an administrator-controlled rider ID.
- ETA response fields and calculation method.
- SSE event names, heartbeat interval and reconnect cursor strategy.
- Idempotency-key policy for order creation and dispatch requests.
