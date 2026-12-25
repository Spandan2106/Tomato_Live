# Dispatch integration testing

The dispatch and lifecycle integration suites require a PostgreSQL database
named `tomato_live_test`. Set `TEST_DATABASE_URL` to that isolated database
before running them. The suites create a randomly named schema, apply all
migrations in that schema, and remove only that schema when the test completes.

Run from `backend`:

```powershell
npm run test:dispatch
npm run test:lifecycle
npm run test:tracking
```

The tracking unit tests do not require PostgreSQL. Integration tests report
themselves as skipped when `TEST_DATABASE_URL` is unset. Do not set it to the
main `tomato_live` database.
