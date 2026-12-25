# Tomato Live

Tomato Live is a backend-focused order dispatch and live-tracking service for a
single city. PostgreSQL is the source of truth for users, orders, offers and
```

The API and each worker are separate processes. The production build and
individual start commands are documented in the
[deployment runbook](backend/DEPLOYMENT.md).

## Database and documentation

Apply migrations in filename order to a new database; do not rerun baseline
migrations against a populated database. See the [database migration notes](backend/database/README.md).

- [API documentation](docs/api-documentation.md)
- [Architecture](docs/architecture.md)
- [Database schema](docs/database-schema.md)
- [Requirements and known validation limits](docs/requirements.md)
- [Render deployment runbook](backend/DEPLOYMENT.md)

## Local setup

Implementation and local setup instructions will be added after the backend foundation is created. Do not add real credentials to this repository.
