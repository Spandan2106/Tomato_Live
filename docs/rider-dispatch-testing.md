<div align="center">

# 🛵 Tomato Live — Rider Dispatch Smoke Test

**End-to-end local verification guide for rider login, live location, offer acceptance, and multi-worker dispatch.**

[![Test Type](https://img.shields.io/badge/Guide-End--to--End_Smoke_Test-10B981?style=for-the-badge)](#1--reuse-an-existing-rider-for-frontend-login)
[![Processes](https://img.shields.io/badge/Topology-API_+_3_Workers_+_Web-6366F1?style=for-the-badge)](#2--start-the-application)
[![Freshness](https://img.shields.io/badge/Location_TTL-60_Seconds-F59E0B?style=for-the-badge)](#4--dispatch-eligibility-checklist)
[![Offer Window](https://img.shields.io/badge/Offer_Expiry-30_Seconds-EF4444?style=for-the-badge)](#4--dispatch-eligibility-checklist)

[Rider Login Setup](#1--reuse-an-existing-rider-for-frontend-login) • [Start Application](#2--start-the-application) • [Evaluator Actors](#3--evaluator-actors) • [Eligibility Checklist](#4--dispatch-eligibility-checklist)

</div>

---

## 1. 🔑 Reuse an Existing Rider for Frontend Login

Existing rider passwords cannot be recovered from their password hashes. The trusted CLI can safely replace one without creating another rider account. For example, `rider.test@example.com` is an existing active, approved rider with no current load:

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run build
npm run provision:user
```

* At the prompts, enter the existing rider email, choose `RESET_RIDER_PASSWORD`, then enter and confirm a password. Password input is hidden and is not printed by the tool.
* **Do not** select `CREATE_RIDER` for this test.
* If an account is not approved, run the command again with `APPROVE_RIDER`, or use the authenticated **Admin → Rider management** page.

### 🧪 End-to-End Walkthrough

Start the web app and API as described below, then follow these steps:

1. **Rider Login:** Open `http://localhost:5173/login` and sign in with the rider email and the password just set in the hidden prompt. Login routes riders to `/rider`.
2. **Go Online & Share Location:** Allow browser location access. Select **Go online**; the rider page submits a location before changing availability and starts automatic updates. Keep the page open and location sharing active—dispatch requires a location no more than `60 seconds` old.
3. **Place Customer Order:** In a separate customer session, place an order for a delivery address near the rider.
   * New orders use pay-later: their payment status remains `PENDING` and dispatch is queued without marking them paid.
   * The current menu's **Veg Burger** uses `2` capacity units—ensure the rider has enough unused capacity for the order.
4. **Accept Delivery Offer:** Open **Delivery offers** or wait for the page's polling refresh, then select **Accept offer**. An assignment is created **only** after the backend accepts the rider's offer.
5. **Verify Live Tracking:** In the customer session, open the order to verify its `ASSIGNED` state, assigned rider, and live tracking. Keep the rider location fresh for current coordinates and ETA.

> **ℹ️ Offer Expiration Note:** The existing backend does not provide manual offer rejection. Offers expire automatically and are redispatched through the expiration worker.

---

## 2. 🚀 Start the Application

Run each command in its **own PowerShell terminal**. The API and workers load `backend/.env` themselves; do not print or copy its values.

| Terminal | Service | Directory | Command |
| --- | --- | --- | --- |
| **Terminal 1** | 🌐 HTTP API Server | `E:\TMSL\GitHub\Tomato_Live\backend` | `npm run dev` |
| **Terminal 2** | 📤 Outbox Publisher | `E:\TMSL\GitHub\Tomato_Live\backend` | `npm run worker:publisher` |
| **Terminal 3** | ⚙️ Dispatch Worker | `E:\TMSL\GitHub\Tomato_Live\backend` | `npm run worker:dispatch` |
| **Terminal 4** | ⏱️ Expiration Worker | `E:\TMSL\GitHub\Tomato_Live\backend` | `npm run worker:expiration` |
| **Terminal 5** | 🖥️ Frontend Web App | `E:\TMSL\GitHub\Tomato_Live` | `npm run dev` |

**Quick Copy Commands:**

```powershell
# Terminal 1 — API Server
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run dev

# Terminal 2 — Outbox Publisher
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run worker:publisher

# Terminal 3 — Dispatch Worker
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run worker:dispatch

# Terminal 4 — Offer Expiration Worker
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
npm run worker:expiration

# Terminal 5 — Frontend Web App
Set-Location E:\TMSL\GitHub\Tomato_Live
npm run dev
```

> **🩺 Readiness Check:** Confirm `http://localhost:5000/health/ready` returns PostgreSQL and Redis as `ok`. That endpoint does **not** confirm worker health—keep all three worker terminals running and inspect their logs.

---

## 3. 🤖 Evaluator Actors

* Apply `backend/database/migrations/011_restaurant_actor_role.sql` to the intended application database before using evaluator actors. Confirm the target database name before applying the migration; it only expands the user role constraint to include `RESTAURANT`.
* The endpoint is disabled unless `EVAL_ENABLED` is set to `"true"`. To enable it for a local evaluator session, set the variable in the API terminal before starting the API:

```powershell
Set-Location E:\TMSL\GitHub\Tomato_Live\backend
$env:EVAL_ENABLED = "true"
npm run dev
```

* Call `POST http://localhost:5000/api/eval/actors` with the contract request and keep the returned bearer tokens private.
* Evaluator actors have no password; authenticate API requests using their returned tokens. For manual password-based browser testing, reset an existing rider password as described in Section 1 rather than creating another rider.

---

## 4. ✅ Dispatch Eligibility Checklist

* [ ] Rider account is **active** and **approved**.
* [ ] Rider status is `AVAILABLE`, has **unused capacity**, and has sent a location within the last `60 seconds`.
* [ ] Rider is near the order (candidates are ordered by PostgreSQL's **Haversine distance** calculation).
* [ ] API, outbox publisher, dispatch worker, and offer expiration worker are all running, and PostgreSQL/Redis are reachable.
* [ ] The order is in `READY_FOR_DISPATCH` state (offers expire after `30 seconds`).
* [ ] The rider explicitly accepts the offer (dispatch does not assign merely because an offer was created).

> **🧪 Integration Test Database Warning:** For integration tests, set `TEST_DATABASE_URL` **only** to the disposable `tomato_live_test` database. The test suites reject other database names and create/drop isolated schemas there.
```

