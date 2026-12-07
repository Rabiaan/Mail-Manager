# Architecture — Mailbox Order Manager

## Overview

```text
+---------------------+        HTTPS / JSON        +---------------------------+
|  React SPA Client   | <------------------------> |   Express API Server      |
|  (src/App.tsx)      |   Bearer Token + Idem Key  |   (server.ts, port 3000)  |
+---------------------+                            +-------------+-------------+
                                                                 |
                                                   Application Services
                                                   (Create / Get / Retry)
                                                                 |
                                                   OrderRepository (pg Pool)
                                                                 |
                                                                 v
+---------------------+  FOR UPDATE SKIP LOCKED   +---------------------------+
|  Standalone Worker  | <------------------------> |   Neon PostgreSQL 18      |
|  (src/worker/)      |   + Lease Token Fencing    |   (pooled app / direct    |
+----------+----------+                            |    migrations)            |
           |                                       +---------------------------+
           v
+---------------------+
|  Provider Registry  |
|  Google | Microsoft |
+---------------------+
```

## Implemented Patterns

### 1. Layered Architecture
- **Domain (`src/features/orders/domain/`)**: Contains enums (`Role`, `Provider`, `OrderStatus`, `MailboxStatus`), typed `AppError` subclasses (`order.errors.ts`), and the pure state machine (`order-state-machine.ts`).
- **Application (`src/features/orders/application/services/`)**: Orchestrates `CreateOrderService`, `GetOrderService`, and `RetryOrderService`, enforcing server-side authorization and idempotency hashing.
- **Infrastructure (`src/features/orders/infrastructure/`)**: Encapsulates PostgreSQL access via `pg` (`db/database.ts`), an async transactional repository (`repositories/order.repository.ts`), and external provider mocks (`providers/`).
- **Presentation (`src/features/orders/presentation/` & `src/client/`)**: Zod input validation, output serializers that strip internal fields (`passwordHash`, `leaseToken`, `requestHash`), and React UI views.
- **Alternative Considered**: Placing validation and queries directly inside Express route handlers. Rejected to keep business rules testable without HTTP and independent of database drivers.

### 2. Order State Machine
- **Location**: `src/features/orders/domain/order-state-machine.ts`
- **Behavior**: Enforces the transition graph:
  - `PENDING -> PROVISIONING` (`SYSTEM` / `ADMIN`)
  - `PROVISIONING -> ACTIVE` (`SYSTEM` / `ADMIN`)
  - `PROVISIONING -> FAILED` (`SYSTEM` / `ADMIN`)
  - `FAILED -> PENDING` (`ADMIN` retry only)
  - Rejects all other transitions and blocks `CUSTOMER` from initiating any status change.
- **Alternative Considered**: Ad-hoc `if (order.status === ...)` checks scattered across services and worker. Rejected because centralized transition enforcement prevents illegal edges across retry and recovery paths.

### 3. Repository & Transactional Consistency
- **Location**: `src/features/orders/infrastructure/repositories/order.repository.ts`
- **Behavior**:
  - `createOrderIdempotent`: Inserts order, `mailboxCount` mailbox rows, and initial `PENDING` audit event inside one PostgreSQL transaction. Relies on `UNIQUE(customer_id, idempotency_key)` and handles `23505` unique-violation races by reading the winning row and comparing the SHA-256 `request_hash` (`200` replay vs `409 Conflict`).
  - `retryFailedOrder`: Executes inside a transaction with `SELECT ... FOR UPDATE` and `WHERE id = $1 AND status = 'FAILED'` so concurrent admin retries cannot double-win, preserves already `ACTIVE` mailboxes, resets non-active mailboxes to `PENDING`, and appends an audit record atomically.
- **Alternative Considered**: In-memory idempotency cache. Rejected because it breaks across process restarts and concurrent requests.

### 4. Strategy & Factory/Registry Pattern (Providers)
- **Location**: `src/features/orders/infrastructure/providers/`
- **Behavior**: `MailboxProvider` interface defines `provisionMailbox(request)` accepting `stableIdempotencyKey`. `GoogleMailboxProvider` and `MicrosoftMailboxProvider` implement ~1.2s–2.7s simulated provisioning with ~20% failure rate (injectable `randomFn` and `delayMs` for deterministic testing). `ProviderRegistry` selects the strategy by `Provider`.
- **Alternative Considered**: Hardcoded `switch (order.provider)` inside `OrderProcessor`. Rejected to isolate provider-specific logic and allow deterministic test doubles.

### 5. Database-Backed Queue, Atomic Claiming, Leases & Recovery
- **Location**: `src/worker/index.ts`, `src/worker/order-worker.ts`, `src/worker/order-processor.ts`
- **Behavior**:
  - Runs as a separate Node.js process (`npm run worker`, also spawned cleanly as a child process by `server.ts` unless `DISABLE_EMBEDDED_WORKER=true`).
  - Uses a short transaction with `SELECT ... WHERE status = 'PENDING' ORDER BY created_at ASC, seq ASC LIMIT 1 FOR UPDATE SKIP LOCKED` to atomically claim one order into `PROVISIONING` with a cryptographic `leaseToken` and `leaseExpiresAt`.
  - Releases the database transaction before calling slow mock providers, renews the lease per mailbox, and verifies `leaseToken` ownership on every mailbox and order completion update (fencing stale workers).
  - `recoverExpiredLeases()` identifies `PROVISIONING` orders whose `lease_expires_at` has passed and transitions them `PROVISIONING -> FAILED` with an explicit recovery audit entry so an admin can safely retry them while preserving any already `ACTIVE` mailboxes.
- **Known Limitation (External Exactly-Once Semantics)**: Database locking prevents two workers from claiming the same order simultaneously, and `stableIdempotencyKey` is passed to providers, but a crash occurring *after* an external provider succeeds and *before* the database commits the mailbox update cannot be prevented by DB locks alone—production providers require provider-side idempotency keys or reconciliation sweeps.
- **Alternative Considered**: Adding Redis + BullMQ. Rejected to keep infrastructure minimal and self-contained on the primary database.

### 6. PostgreSQL / Neon Connection Strategy
- **Location**: `src/features/orders/infrastructure/db/database.ts`
- The application uses the pooled Neon connection (`DATABASE_URL`) because the Express server is a long-running Node process.
- Migrations and `npm run seed` use the direct connection (`DATABASE_URL_UNPOOLED`) and serialize DDL with `pg_advisory_lock(728192431)`, so the web server and worker can start concurrently without racing `CREATE TABLE`.
- `sslmode=require` is normalized to `sslmode=verify-full` before dialing so a future `pg` major-version change cannot silently weaken certificate verification.
- Integration tests connect to the direct endpoint and set a per-session `search_path` to an isolated schema.
