# Data model

Every table also has `id`, `created_at` and `updated_at`. Totals, savings and statuses are not stored: they are calculated from these rows.

```mermaid
erDiagram
    USER ||--|| PROFILE : has
    USER |o--o{ CATEGORY : "owns custom"
    USER ||--o{ TRANSACTION : records
    USER ||--o{ BUDGET : sets
    USER ||--o{ RECURRING_TRANSACTION : schedules
    USER ||--o{ SAVINGS_GOAL : "saves for"
    USER ||--o{ NOTIFICATION : receives
    CATEGORY ||--o{ TRANSACTION : classifies
    CATEGORY |o--o{ BUDGET : "limits (none = overall)"
    CATEGORY ||--o{ RECURRING_TRANSACTION : classifies
    RECURRING_TRANSACTION |o--o{ TRANSACTION : generates
    SAVINGS_GOAL ||--o{ SAVINGS_CONTRIBUTION : "is filled by"

    USER {
        string email UK "used to sign in"
        string password "hashed"
    }
    PROFILE {
        string currency "a label, never a conversion"
        string timezone "decides what today means"
    }
    CATEGORY {
        bigint user_id FK "empty for the 16 shared defaults"
        string name "unique per user and type"
        string type "income or expense, fixed"
        string color
        string icon
    }
    TRANSACTION {
        bigint user_id FK
        bigint category_id FK "protected from deletion"
        bigint recurring_source_id FK "empty if entered by hand"
        string type
        decimal amount "above 0"
        date date "unique per recurring_source_id"
        string description
        string payment_method
        text notes
    }
    BUDGET {
        bigint user_id FK
        bigint category_id FK "empty for the overall budget"
        date month "always the 1st"
        decimal amount
    }
    RECURRING_TRANSACTION {
        bigint user_id FK
        bigint category_id FK
        string type
        decimal amount
        string description
        string payment_method
        text notes
        string frequency "daily, weekly, monthly, yearly"
        date start_date
        date end_date "optional"
        date next_due_date
        int occurrences_generated
        bool is_active
    }
    SAVINGS_GOAL {
        bigint user_id FK
        string name "unique per user"
        decimal target_amount
        date target_date "optional"
    }
    SAVINGS_CONTRIBUTION {
        bigint goal_id FK
        decimal amount "above 0"
        date date
        string note
    }
    NOTIFICATION {
        bigint user_id FK
        string type
        string title
        string message
        bool is_read
        string dedupe_key "unique per user: an alert is sent once"
        json metadata
    }
```
