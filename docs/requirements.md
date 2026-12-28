<div align="center">

# 📋 Tomato Live — Requirements & Boundaries

**Functional specifications, business rules, concurrency invariants, and acceptance criteria.**

[![Scope](https://img.shields.io/badge/Scope-Single_City_Backend-3B82F6?style=for-the-badge)](#1--problem-statement)
[![Target Scale](https://img.shields.io/badge/Target_Scale-50k_Orders%2FDay_(Unverified)-F59E0B?style=for-the-badge)](#8--acceptance-criteria)
[![Core Invariant](https://img.shields.io/badge/Invariant-Zero_Double_Assignments-EF4444?style=for-the-badge)](#4--business-rules)
[![Deliverable](https://img.shields.io/badge/Primary_Deliverable-REST_&_SSE_API-10B981?style=for-the-badge)](#1--problem-statement)
[![Status](https://img.shields.io/badge/Status-Implementation_Boundaries-6366F1?style=for-the-badge)](#)

[Problem](#1--problem-statement) • [Goals](#2--goals) • [Functional](#3--functional-requirements) • [Business Rules](#4--business-rules) • [Non-Functional](#5--non-functional-requirements) • [Assumptions](#6--initial-assumptions-requiring-validation) • [Edge Cases](#7--edge-cases-to-test) • [Acceptance](#8--acceptance-criteria) • [Out of Scope](#9--out-of-scope-for-the-initial-submission)

</div>

---

## 1. 🎯 Problem Statement

**Tomato Live** is an order dispatch and live-tracking backend. When an order is ready for dispatch, the system must assign a nearby eligible rider within seconds. An order must **never** be assigned to two riders, a rider must **not** exceed their carrying capacity, and customers must be able to see the rider's movement and an ETA.

- **Document Status:** Requirements and implementation boundaries
- **Project Type:** Backend engineering assignment *(a frontend is optional; the API and backend behaviour are the primary deliverables)*
- **Deployment Context:** One city
- **Scale Stated in Problem:** `50,000 orders per day` *(not yet load-tested)*

---

## 2. 🚀 Goals

- Accept and manage customer orders.
- Identify nearby riders who are eligible for an order.
- Assign each order safely to one rider.
- Enforce rider carrying capacity.
- Receive and store rider location updates.
- Provide live order/rider tracking to customers.
- Calculate and refresh an ETA.
- Recover safely from transient dispatch and infrastructure failures.

---

## 3. ⚙️ Functional Requirements

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| `FR-01` | The system shall allow a customer to create an order. | `Must` |
| `FR-02` | The system shall store the order and its item/load information. | `Must` |
| `FR-03` | The system shall identify nearby riders using their latest known location. | `Must` |
| `FR-04` | The system shall consider only riders who are available and eligible. | `Must` |
| `FR-05` | The system shall enforce each rider's carrying capacity. | `Must` |
| `FR-06` | The system shall assign an order to no more than one rider. | `Must` |
| `FR-07` | The system shall prevent a rider from accepting work beyond their capacity. | `Must` |
| `FR-08` | The system shall expose order status to an authorized customer. | `Must` |
| `FR-09` | The system shall accept rider location updates. | `Must` |
| `FR-10` | The system shall provide live tracking updates to the customer. | `Must` |
| `FR-11` | The system shall provide an ETA and update it when relevant location data changes. | `Must` |
| `FR-12` | The system shall handle the case where no eligible rider is found. | `Must` |
| `FR-13` | The system shall retry or recover from transient dispatch processing failures without creating duplicate assignments. | `Must` |
| `FR-14` | The system shall record important order and assignment state transitions. | `Should` |

---

## 4. ⚖️ Business Rules

1. **Single Active Assignment:** An order can have at most one current active rider assignment.
2. **Rider Eligibility:** A rider can receive an assignment only if the rider is active, available, and has sufficient remaining capacity.
3. **Transactional Authority:** The assignment decision must be committed in PostgreSQL using a transaction and concurrency-safe locking/constraints.
4. **Data & Queue Separation:** PostgreSQL ranks rider candidates and is authoritative for assignment eligibility. Redis is used by BullMQ for job transport.
5. **Idempotent Execution:** A job may be delivered more than once. Dispatch processing must therefore be idempotent.
6. **Durable Recovery:** A failed or delayed background job must not cause an order to be silently lost. The system needs retry and recovery handling.
7. **Location Freshness:** Location data may be stale. The backend must apply a freshness rule before treating a rider as a nearby candidate.
8. **Customer Ownership:** A customer may track only an order they are authorized to access.
9. **Rider Ownership:** A rider may update only their own location and permitted order state.
10. **No-Rider Fallback:** An order with no eligible rider remains unassigned and can be retried or surfaced for operational handling.
11. **Operator Approval:** A rider must be approved by an operator before rider operations or dispatch are permitted.
12. **Privilege Isolation:** Public registration must not grant `RIDER` or `ADMIN` privileges.

---

## 5. 🛡️ Non-Functional Requirements

| ID | Requirement |
| :--- | :--- |
| `NFR-01` | Dispatch should normally complete within seconds under expected operating conditions. |
| `NFR-02` | The system must preserve assignment correctness under concurrent requests and workers. |
| `NFR-03` | The system must support the stated workload of 50,000 orders per day. |
| `NFR-04` | API inputs must be validated and errors returned consistently. |
| `NFR-05` | Secrets and credentials must be supplied through environment configuration, not committed to Git. |
| `NFR-06` | The system should expose health and readiness information for deployment monitoring. |
| `NFR-07` | Important failures must be logged with enough context to diagnose them. |
| `NFR-08` | The tracking API should support long-lived client connections and client reconnection. |

---

## 6. 🔍 Initial Assumptions Requiring Validation

> **⚠️ Note:** These are implementation assumptions, not facts explicitly guaranteed by the problem statement.

- **Order Load:** Each order has a measurable load or capacity requirement.
- **Rider Capacity:** Each rider has a maximum carrying capacity and a current assigned load.
- **Telemetry Source:** Rider availability and latest location are updated by the rider application or a trusted simulator.
- **Routing & ETA:** Distance is initially calculated from coordinates; road-network routing may be added if an ETA provider is available.
- **Proximity Formula:** “Nearest” currently means straight-line **Haversine distance**, not road travel time.
- **Auth & Provisioning:** Authentication uses one-day JWT access tokens and database-backed role checks. Public signup is customer-only; trusted operator provisioning creates approved riders and administrators.

---

## 7. 🧪 Edge Cases to Test

- [ ] No rider is available.
- [ ] Nearby riders have stale location updates.
- [ ] The nearest rider does not have enough remaining capacity.
- [ ] Two orders attempt to reserve the same rider concurrently.
- [ ] Two workers process the same dispatch job.
- [ ] A dispatch job is retried after a timeout even though the first attempt committed.
- [ ] Redis is unavailable or returns stale candidates.
- [ ] PostgreSQL is temporarily unavailable.
- [ ] A rider disconnects during an active order.
- [ ] A customer reconnects to the SSE stream.
- [ ] An order is cancelled while dispatch is in progress.
- [ ] A rider location update arrives out of order.

---

## 8. ✅ Acceptance Criteria

The initial release is acceptable when:

- [ ] An order can be created and retrieved through the API.
- [ ] A dispatch request finds and assigns an eligible nearby rider, when one exists.
- [ ] Concurrent dispatch attempts cannot create duplicate active assignments.
- [ ] Rider capacity is never exceeded by committed assignments.
- [ ] No-rider and failure cases are represented clearly and can be retried safely.
- [ ] A customer authorized for an order can receive live tracking updates.
- [ ] Rider location and ETA information can be updated during an active delivery.
- [ ] Automated tests cover the critical business rules and concurrency cases.

> **📊 Capacity Disclaimer:** The stated `50,000-orders-per-day` requirement has **not** been validated with load testing. No production capacity claim should be inferred from functional tests.

---

## 9. 🚫 Out of Scope for the Initial Submission

- Multi-city routing and multi-region deployment.
- Kafka or a separate event-streaming platform.
- Kubernetes and a microservices migration.
- Payments, restaurant menus and inventory management.
- Advanced route optimization across multiple simultaneous deliveries unless required by the final specification.
- A production-grade external mapping/traffic integration unless credentials and time permit.
