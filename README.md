 <div align="center">

# 🍅 Tomato Live

**Resilient, single-city order dispatch and real-time live-tracking backend.**

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Source_of_Truth-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-Caching_%26_Queues-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io/)
[![BullMQ](https://img.shields.io/badge/BullMQ-Async_Workers-FF6B6B?style=for-the-badge)](https://docs.bullmq.io/)
[![SSE](https://img.shields.io/badge/Live_Tracking-SSE_Streams-00B4D8?style=for-the-badge)](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events)
[![Status](https://img.shields.io/badge/Status-Active_Development-F59E0B?style=for-the-badge)](#)

[Documentation](https://github.com/Spandan2106/Tomato_Live/blob/main/docs/api-documentation.md) • [Architecture](https://github.com/Spandan2106/Tomato_Live/blob/main/docs/architecture.md) • [Requirements](https://github.com/Spandan2106/Tomato_Live/blob/main/docs/requirements.md) • [Rider-Dispatch](https://github.com/Spandan2106/Tomato_Live/blob/main/docs/rider-dispatch-testing.md) • [Database](https://github.com/Spandan2106/Tomato_Live/blob/main/docs/database-schema.md) • [Problem_Statement](https://github.com/Spandan2106/Tomato_Live/blob/main/PROBLEM_STATEMENT.md)

</div>

---

## 📖 Overview

**Tomato Live** is a backend-focused order dispatch and live-tracking service built for single-city delivery operations.

- **PostgreSQL** serves as the strict source of truth for users, orders, dispatch offers, and rider assignments.
- **Redis & BullMQ** power asynchronous background job execution.
- **Transactional Outbox Pattern** ensures that committed order events are durably persisted before being published to the message queue.

The system focuses on reliable order processing, intelligent rider allocation, concurrency safety, and real-time delivery tracking.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    Client([📱 Client / Rider App]) -->|REST + Idempotency| API[🚀 Core API Server]

    API -->|ACID Transactions| PG[(🐘 PostgreSQL)]

    PG -->|Outbox Polling| Outbox[📤 Outbox Publisher]

    Outbox -->|Enqueue Jobs| Redis[(⚡ Redis / BullMQ)]

    Redis --> Dispatch[🛵 Dispatch Worker]

    Redis --> Recovery[⏱️ Expiration & Recovery Worker]

    Dispatch -->|Nearest Rider Matching| PG

    API -->|Server-Sent Events| Client
```

---

## ✨ Implemented Backend Capabilities

### 🔐 Authentication & Role Provisioning

- **Customer Access:** Public registration and login endpoints creating customer accounts exclusively.
- **Role Governance:** Administrators and approved riders are operator-provisioned to prevent unauthorized fleet access.
- **Abuse Protection:** Request rate limiting on login and registration endpoints.

### 📦 Order Lifecycle & Dispatch Engine

- **Idempotent Order Creation:** Safe retries using client-supplied idempotency keys.
- **Atomic Cancellations:** Pre-pickup customer cancellations release rider assignments and capacity within a single PostgreSQL transaction.
- **Smart Matching:** Selects the nearest eligible rider and issues time-bound, expiring offers.
- **Transactional Acceptance:** Handles offer acceptance and order-state transitions while protecting against concurrent assignments.
- **Capacity Management:** Prevents riders from exceeding their configured delivery capacity.

### ⚙️ Background Workers & Fault Tolerance

- **Outbox Publisher:** Reliably relays committed database events to BullMQ.
- **Dispatch Worker:** Processes incoming order assignments asynchronously.
- **Expiration & Recovery Worker:** Reclaims timed-out offers and prevents stuck orders.
- **Failure Recovery:** Persists terminal job failures and reconciles failed queue jobs with database state.
- **Health Monitoring:** Dedicated readiness probes verifying PostgreSQL and Redis connectivity.

### 📡 Real-Time Live Tracking (SSE)

- **Customer-Owned Streams:** Secure Server-Sent Events delivering order-state updates and approximate ETAs.
- **Backpressure & Resource Safety:** Per-order subscriber limits, automatic disconnect cleanup, and bounded buffering for slow consumers.
- **Live Order Updates:** Customers can receive relevant delivery progress without repeatedly polling the API.

---

## 🚀 Local Development

### 1. Configure Environment

Navigate to the `backend` directory and configure the required environment variables as defined in the Deployment Runbook.

### 2. Install Dependencies

```powershell
npm install
```

### 3. Start Development Server

```powershell
npm run dev
```

> **⚠️ Process Architecture Note:** The API server and background workers run as separate processes. Refer to the Deployment Runbook for production builds and individual worker startup commands.

---

## 🗄️ Database Migrations

Apply migrations in **strict filename order** when initializing a fresh database.

> **🛑 Warning:** Never rerun baseline migrations against an already populated database. Review the Database Migration Notes before applying schema changes.

---

## 📚 Documentation

| Guide | Description |
|---|---|
| 🔌 **API Documentation** | Endpoints, request/response payloads, authentication headers, and SSE schemas. |
| 🏛️ **Architecture** | Transactional outbox, worker topology, and order state machines. |
| 🧬 **Database Schema** | Entity relationships, indexes, constraints, and transaction boundaries. |
| 📋 **Requirements & Limits** | Functional specifications and known validation constraints. |
| ☁️ **Render Deployment Runbook** | Environment variables, build steps, and multi-process startup commands. |

---

## 📊 Operational & Capacity Notes

- **Throughput Disclaimer:** No verified 50,000-orders-per-day capacity claim is made at this stage.
- **Scalability:** The architecture uses asynchronous workers, Redis-backed queues, database transactions, and indexed queries to support scalable order processing.
- **Next Milestones:** Comprehensive load testing, performance benchmarking, and measured production deployment limits remain outstanding.

---

<div align="center">

**Built with ❤️ for reliable, real-time delivery operations.**

</div>
