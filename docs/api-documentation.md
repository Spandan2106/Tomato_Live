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
- Idempotency-key policy for order creation and dispatch requests.
