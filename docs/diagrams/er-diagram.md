# Tomato Live — Entity Relationship Diagram

**Status:** Phase 1 PostgreSQL foundation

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
        varchar email UK
        varchar role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    RIDERS {
        uuid id PK,FK
        varchar availability_status
        numeric max_capacity
        numeric current_load
        numeric latest_latitude
        numeric latest_longitude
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
        numeric assigned_capacity
        timestamptz assigned_at
        timestamptz ended_at
    }

    RIDER_LOCATIONS {
        uuid id PK
        uuid rider_id FK
        numeric latitude
        numeric longitude
        timestamptz recorded_at
        timestamptz received_at
    }

    DISPATCH_ATTEMPTS {
        uuid id PK
        uuid order_id FK
        varchar job_id
        integer attempt_number
        varchar status
        timestamptz started_at
        timestamptz completed_at
    }
```

## Integrity rule

An order may have multiple historical assignment records, but no more than one assignment with `status = 'ACTIVE'`. The migration enforces this with the partial unique index `assignments_one_active_order_uidx`.
