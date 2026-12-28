<div align="center">

# 🎯 Tomato Live — Problem Statement

**Software Engineer (Backend) · Round 2 Build Challenge**  
*Hosted by [AccioJob](https://acciojob.com/) & [Codolio](https://codolio.com/) · **AiOpen 2026***

[![Event](https://img.shields.io/badge/Challenge-AiOpen_2026-8B5CF6?style=for-the-badge)](https://acciojob.com/)
[![Organizer](https://img.shields.io/badge/Organizer-AccioJob-3B82F6?style=for-the-badge)](https://acciojob.com/)
[![Partner](https://img.shields.io/badge/Portfolio_Partner-Codolio-06B6D4?style=for-the-badge)](https://codolio.com/)
[![Track](https://img.shields.io/badge/Role-Software_Engineer_(Backend)-10B981?style=for-the-badge)](#1--overview)
[![Target Scale](https://img.shields.io/badge/Target_Scale-50%2C000_Orders%2FDay-F59E0B?style=for-the-badge)](#1--overview)
[![Total Score](https://img.shields.io/badge/Evaluation-100_%2B_30_Bonus_Pts-22C55E?style=for-the-badge)](#6--evaluation-checklist)
[![Deadline](https://img.shields.io/badge/Submission-27_Dec_11%3A59_PM_IST-EF4444?style=for-the-badge)](#7--pre-submission-checklist)

[Overview](#1--overview) • [Architecture](#2--architecture-expected) • [API Contract & Test Hooks](#3--required-contract--test-hooks) • [Core Requirements](#4--core-requirements) • [Bonus](#5--bonus-features) • [Evaluation](#6--evaluation-checklist) • [Submission Checklist](#7--pre-submission-checklist)

</div>

---

## 1. 📖 Overview

**Tomato Live: Order Dispatch and Live Tracking Backend**  
*Built for **AiOpen 2026 — Round 2** by [AccioJob](https://acciojob.com/) & [Codolio](https://codolio.com/).*

Tomato processes **50,000 orders per day** in a single city. When food is ready, the nearest free rider must be assigned within seconds:
- **Zero Double Assignments:** No order may ever be assigned to two riders.
- **Strict Capacity Enforcement:** No rider may take more load than they can carry.
- **Real-Time Tracking:** Customers must see the rider move live with a continuously updating ETA.

> **Deliverable Scope:** Build the backend. A frontend is optional; the API is what automated evaluation tests. Your GitHub repository must be **public** and created after the brief unlocked (`21 Dec, 12:00 AM`).
## 2. 🏗️ Architecture Expected

- **Order API:** Handles customer orders, status transitions, and authentication.
- **Async Dispatch Worker:** Queue-driven background worker (dispatch must **never** execute synchronously inside the HTTP request).
- **Rider Location Ingestion:** High-frequency location pings (every `5 seconds`).
- **Realtime Gateway:** `WebSocket` or `SSE` stream for live order tracking.
- **Deployment Topology:** One deployable with clear internal modules is acceptable.

---

## 3. 🔌 Required Contract & Test Hooks

### Mandatory Endpoints
| Method & Path | Description |
| :--- | :--- |
| `POST /api/orders` | Create an order (requires `Idempotency-Key` header) |
| `GET /api/orders/:id` | Retrieve order details (`id`, `status`, and `total` included in JSON) |
| `POST /api/orders/:id/status` | Transition order lifecycle status |
| `POST /api/riders/:id/location` | Ingest rider coordinates |
| `POST /api/riders/:id/offers/:offerId/accept` | Accept a pending dispatch offer |
| `GET /api/orders/:id/track` *(or WS channel)* | Live customer tracking stream (`SSE` or documented `WebSocket` channel) |
| `GET /docs` | Interactive OpenAPI documentation |

### Exact Automated Test Hooks
> **⚠️ Critical:** Keep these exact endpoint paths, payloads, and environment variables unchanged for the automated test suite.

1. **Evaluator Actor Provisioning (`POST /api/eval/actors`)**
   - Enabled via an environment flag on your deployment.
   - **Request:**
     ```json
     {
       "riders": 5,
       "restaurants": 2,
       "customers": 5,
       "near": { "lat": 22.5726, "lng": 88.3639 },
       "rider_capacity": 2
     }
     ```
   - **Response:**
     ```json
     {
       "riders": [{ "id": "...", "token": "...", "capacity": 2 }],
       "restaurants": [{ "id": "...", "token": "..." }],
       "customers": [{ "id": "...", "token": "..." }]
     }
     ```
2. **Rider Pending Offers (`GET /api/riders/:id/offers`)**
   - Returns `{"offers": [{"offer_id", "order_id"}]}` for that rider.
3. **Signed Payment Webhook (`POST /api/payments/webhook`)**
   - **Header:** `X-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`
   - **Body:** `{"id": "...", "type": "payment.succeeded", "data": {"order_id": "...", "amount": 150}}`
   - **Deployment Secret:** Configure the webhook secret on your deployment to `whsec_aiopen_r2_test` so automated tests can sign events.
4. **Order JSON Shape**
   - Must include `id`, `status`, and `total`.

---

## 4. ⚙️ Core Requirements

### 🔴 Mandatory Requirements
| ID | Area | Specification |
| :--- | :--- | :--- |
| **`M1`** | **Auth & Roles** | `customer`, `restaurant`, `rider`, and `admin` roles (JWT), strict input validation, and one consistent error format. |
| **`M2`** | **Order State Machine** | Enforce legal transitions only (`PLACED` → `ACCEPTED` → `READY` → `PICKED_UP` → `DELIVERED`, plus cancellation rules) and idempotent order creation. |
| **`M3`** | **Rider Locations** | Store high-frequency pings efficiently (`Redis GEO`, `PostGIS`, or similar). Riders silent for `60 seconds` automatically go offline. |
| **`M4`** | **Concurrent Dispatch** | When an order is `READY`, offer it to the nearest available rider within a radius. Must be accepted within `30 seconds` or move to the next rider. Safe under parallel dispatch: never two riders for one order, never exceeding rider capacity. |
| **`M5`** | **Live Tracking** | Customers subscribe to their order and receive live rider location, status updates, and a dynamically updating ETA. |
| **`M6`** | **Payments** | Mock provider sends a signed webhook—verify signature, process idempotently, and only accept the order after payment succeeds. |
| **`M7`** | **AI Support** | `POST /api/support/ask` answers *"where is my order?"* and *"why is it late?"* from real order data through tool calls without ever inventing a status, and classifies delay reasons for ops. |

### 🟢 Good to Have
- **`G1` Integration Tests:** Automated tests covering concurrent dispatch race conditions.
- **`G2` Load Simulator:** Simulator script generating `200 orders` and `100 moving riders`.

---

## 5. 🌟 Bonus Features (`+30 Points`)

- **Route Batching:** Batching `2` orders along one route to a single rider.
- **Surge-Aware Assignment:** Intelligent dispatch factoring in demand/supply surge.
- **Rate Limiting:** Protecting API endpoints against traffic spikes and abuse.

---

## 6. 📊 Evaluation Checklist

| Area | What Evaluators Look For | Points |
| :--- | :--- | :---: |
| **API Design & Auth** | Roles, validation, consistent errors, OpenAPI docs | `10` |
| **State Machine & Idempotency** | Illegal transitions rejected, zero duplicate orders | `15` |
| **Location Store** | Efficient writes, nearest-rider queries, `60s` offline detection | `10` |
| **Dispatch Under Concurrency** | Simulator stress test: `100 riders`, `300 orders` in `2 minutes`, zero double assignments | `20` |
| **Realtime Tracking & ETA** | Events arrive reliably, sensible ETA updates | `15` |
| **Payment Webhook** | Forged and replayed webhooks rejected | `10` |
| **AI Support** | Grounded answers from real DB state, no invented status | `10` |
| **Engineering Quality** | Automated tests, live deployment, clear documentation | `10` |
| **Bonus** | Any bonus feature working live | `+30` |

> **🎙️ AI Walkthrough Focus Areas:**
> 1. How you prevent **double assignment** under concurrency.
> 2. What happens when a **rider accepts after the 30-second timeout**.
> 3. How high-frequency **location writes scale**.

---

## 7. ✅ Pre-Submission Checklist

- [ ] **Public Repository:** GitHub repo is public and created after `21 Dec, 12:00 AM`.
- [ ] **Clean Git History:** No secrets, `.env` files, or private keys committed in the repo or its history.
- [ ] **Live Deployment:** Deployed URL works in an incognito window and remains active through `31 Jan`.
- [ ] **`README.md`:** Includes local setup, `.env.example` reference, test logins, feature status, and AI usage log.
- [ ] **`ARCHITECTURE.md`:** Includes system diagram, data model, and engineering trade-offs.
- [ ] **Exact Contracts:** Required endpoints, test hooks, and tool names preserved verbatim.
