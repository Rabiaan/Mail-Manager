# AI Worklog — Mailbox Order Manager

This worklog records the real implementation session for the Mailbox Order Manager application in the current workspace.

> **Historical note:** Phases 1–6 below describe the first build, which used SQLite. The data layer was subsequently migrated to Neon PostgreSQL (phase 7). SQLite references in phases 1–6 are kept as history; see `README.md` and `docs/ARCHITECTURE.md` for the current design.

## Implementation Timeline

1. **Project Foundation & Strict TypeScript Setup**
   - Configured `tsconfig.json` (`strict: true`, `noUncheckedIndexedAccess: true`), `package.json` scripts (`dev`, `start`, `worker`, `seed`, `test`, `lint`, `build`), `.env.example`, and font/theme setup in `index.html` and `src/index.css`.
   - Installed `better-sqlite3`, `bcryptjs`, `zod`, `vitest`, and type definitions.

2. **Domain State Machine & Database Layer**
   - Built pure domain types (`order.types.ts`), typed `AppError` hierarchy (`order.errors.ts`), and `order-state-machine.ts` with zero framework or database imports.
   - Built SQLite WAL schema, migrations, and idempotent seeding (`database.ts`) plus `SqliteOrderRepository` (`order.repository.ts`) for atomic order/mailbox/audit transactions, unique-constraint idempotency, immediate-transaction worker claiming, lease recovery, and stale-worker fencing.

3. **Authentication, Services & API Routes**
   - Implemented `CreateOrderService`, `GetOrderService`, and `RetryOrderService`.
   - Implemented HMAC-SHA256 Bearer session tokens (`session.ts`), `requireAuth` / `requireRole` middleware, presentation serializers (`order.serializer.ts`) stripping sensitive/internal columns, and consistent `{ error: { code, message, details } }` responses.

4. **Standalone Worker & Provider Strategies**
   - Implemented `MailboxProvider` interface, `GoogleMailboxProvider`, `MicrosoftMailboxProvider`, and `ProviderRegistry`.
   - Implemented `OrderProcessor`, `OrderWorker`, and standalone entrypoint `src/worker/index.ts`, with `server.ts` spawning the worker as an independent OS child process when `DISABLE_EMBEDDED_WORKER !== "true"`.

5. **Customer & Admin Frontend**
   - Built `LoginView`, `CustomerDashboardView`, `CreateOrderView` (with per-submission idempotency key preservation across retries), `OrderDetailView` (with per-mailbox grid, audit log, live polling, and admin retry confirmation), and `AdminOrdersView` (with status/provider filters and pagination).

6. **Automated Verification & Documentation**
   - Added unit tests (`tests/unit/order-state-machine.test.ts`) and integration tests (`tests/integration/create-order.test.ts`, `tests/integration/worker-and-retry.test.ts`).

7. **PostgreSQL / Neon Migration**
   - Replaced `better-sqlite3` with `pg` on Neon PostgreSQL 18: async `OrderRepository`, pooled app/worker connections, direct migrations under `pg_advisory_lock`, SSL `verify-full`, and `seq BIGSERIAL` ordering instead of `rowid`.
   - Replaced `BEGIN IMMEDIATE` claiming with `FOR UPDATE SKIP LOCKED`, and moved integration tests to isolated PostgreSQL schemas using the unpooled endpoint.
   - Verified lint, unit (5/5), integration (6/6), build, seed, and a live create → worker → `ACTIVE` end-to-end run.

## Design Adjustments & Corrections During Build

- **Runtime Database Adaptation**: The reference playbook targeted Next.js + PostgreSQL/Prisma, whereas the workspace runtime is Vite + React + Express + Node 22. Rather than introducing external Docker dependencies that cannot run inside the preview container, we implemented the relational schema, foreign keys, `UNIQUE(customer_id, idempotency_key)` constraint, and `BEGIN IMMEDIATE` atomic row claiming on SQLite WAL (`better-sqlite3`). *(Superseded by the PostgreSQL/Neon migration in phase 7.)*
- **Lease Recovery State Transition Alignment**: Care was taken so `recoverExpiredLeases()` transitions abandoned `PROVISIONING` orders to `FAILED` (preserving already `ACTIVE` mailboxes and recording a system audit entry) rather than reverting `PROVISIONING -> PENDING`, keeping every transition strictly compliant with the allowed state machine graph (`PENDING -> PROVISIONING -> FAILED -> PENDING` via admin retry).
