# Tomato Live — API Contract (Initial Draft)

**Base path:** `/api/v1`  
**Transport:** HTTPS in deployment  
**Format:** JSON for normal API requests/responses; `text/event-stream` for SSE  
- Idempotency-key policy for order creation and dispatch requests.
