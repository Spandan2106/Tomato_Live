# Tomato Live

Backend-focused order dispatch and live-tracking system for a single city.

Tomato Live is designed around the following core workflow:

1. A customer creates an order.
2. The dispatch system finds nearby riders who are eligible and available.
3. The backend assigns the order safely, ensuring that a rider is not over capacity and an order is not assigned twice.
4. The rider's location is updated while the order is active.
5. The customer receives live tracking updates and an estimated time of arrival (ETA).

## Project status



- Backend: Node.js + Express
Tomato Live is a backend-focused order dispatch and live-tracking service for a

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
