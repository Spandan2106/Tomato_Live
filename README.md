# Tomato Live

Backend-focused order dispatch and live-tracking system for a single city.

Tomato Live is designed around the following core workflow:

1. A customer creates an order.
2. The dispatch system finds nearby riders who are eligible and available.
3. The backend assigns the order safely, ensuring that a rider is not over capacity and an order is not assigned twice.
4. The rider's location is updated while the order is active.
5. The customer receives live tracking updates and an estimated time of arrival (ETA).

## Project status

**Day 1 — documentation and project foundation.** The documents in [`docs/`](docs/) define the initial requirements, architecture, database model and API contracts. These are design documents, not proof that the features have been implemented.

## Planned technology

- Backend: Node.js + Express
- Primary database: PostgreSQL
- Fast location lookup and shared ephemeral state: Redis
- Background jobs: BullMQ
- Live customer updates: Server-Sent Events (SSE)
- Containers: Docker and Docker Compose
- Load testing: k6

The implementation language and specific library versions will be recorded when the backend is initialized. PostgreSQL remains the source of truth for orders and assignments. Redis is an optimization and must not independently decide or permanently own an assignment.

## Repository structure

```text
tomato-live/
├── backend/
├── frontend/
├── docs/
│   ├── requirements.md
│   ├── architecture.md
│   ├── database-schema.md
│   ├── api-documentation.md
│   └── diagrams/
│       └── er-diagram.md
├── README.md
└── .gitignore
```

## Documentation

- [Requirements](docs/requirements.md)
- [Architecture](docs/architecture.md)
- [Database schema](docs/database-schema.md)
- [API documentation](docs/api-documentation.md)
- [ER diagram](docs/diagrams/er-diagram.md)

## Local setup

Implementation and local setup instructions will be added after the backend foundation is created. Do not add real credentials to this repository.
