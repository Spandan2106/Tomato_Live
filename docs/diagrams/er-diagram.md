# Tomato Live — Entity Relationship Diagram

**Status:** Initial conceptual diagram. Update after the database schema is finalized.

```mermaid
erDiagram
    USERS ||--o{ ORDERS : places
    USERS ||--o| RIDERS : "has rider profile"
    ORDERS ||--o{ ORDER_ITEMS : contains
    ORDERS ||--o{ ASSIGNMENTS : has_history
    RIDERS ||--o{ ASSIGNMENTS : receives
    RIDERS ||--o{ RIDER_LOCATIONS : reports
    ORDERS ||--o{ DISPATCH_ATTEMPTS : triggers

    USERS {
        uuid id PK
        varchar name
        varchar email
        varchar role
        boolean is_active
        timestamptz created_at
    }

    RIDERS {
        uuid id PK,FK
        varchar availability_status
        numeric max_capacity
        numeric current_load
        timestamptz last_location_at
    }

    ORDERS {
        uuid id PK
        uuid customer_id FK
        varchar status
        numeric required_capacity
        numeric delivery_latitude
        numeric delivery_longitude
        timestamptz created_at
    }

    ORDER_ITEMS {
        uuid id PK
        uuid order_id FK
        varchar name
        integer quantity
        numeric capacity_units
    }

    ASSIGNMENTS {
        uuid id PK
        uuid order_id FK
        uuid rider_id FK
        varchar status
        timestamptz assigned_at
        timestamptz ended_at
    }

    RIDER_LOCATIONS {
        uuid id PK
        uuid rider_id FK
        numeric latitude
        numeric longitude
        timestamptz recorded_at
    }

    DISPATCH_ATTEMPTS {
        uuid id PK
        uuid order_id FK
        varchar job_id
        integer attempt_number
        varchar status
        timestamptz created_at
    }
```

## Important integrity rule

An order may have multiple historical assignment records, but no more than one assignment with `status = ACTIVE`. Enforce this in PostgreSQL with a partial unique index or an equivalent constraint-backed design.

## Notes

- The diagram is logical, not executable SQL.
- Column types and optionality must be confirmed during migration design.
- `riders.id` is intended to reference `users.id`.
- Location history may be reduced or omitted if only the latest location is required by the final scope.
