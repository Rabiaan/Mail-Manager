# Mailbox Order Manager — Project Instructions

## Stack
- **Web & API:** React 19 + Vite + Express (`server.ts`, port 3000)
- **Language:** Strict TypeScript (`tsconfig.json` with `"strict": true`)
- **Database:** PostgreSQL 18 on Neon (`pg` pool, foreign keys, unique constraints, transactions, `FOR UPDATE SKIP LOCKED`)
- **Validation:** Zod (`src/features/orders/presentation/validators/order.schema.ts`)
- **Worker:** Standalone Node.js process (`src/worker/index.ts`, runnable via `npm run worker`)
- **Tests:** Vitest (`npm test`); integration tests use isolated PostgreSQL schemas

## Architectural Rules
- **Domain (`src/features/orders/domain/`)**: Pure business rules and state transition validation (`order-state-machine.ts`). Zero Express, database-driver, or React imports.
- **Application (`src/features/orders/application/`)**: Use-case services (`CreateOrderService`, `GetOrderService`, `RetryOrderService`).
- **Infrastructure (`src/features/orders/infrastructure/`)**: PostgreSQL migrations/seed (`db/database.ts`), async `OrderRepository` (`repositories/order.repository.ts`), and provider strategies (`providers/`).
- **Presentation (`src/features/orders/presentation/` & `src/client/`)**: Zod schemas, response serializers (stripping `passwordHash`, `leaseToken`, `requestHash`), and React UI components.
- **Server (`src/server/`)**: Thin Express route handlers, HMAC-SHA256 Bearer token auth, `requireAuth`/`requireRole`, and consistent `{ error: { code, message, details } }` error responses.
- **Worker (`src/worker/`)**: Claims `PENDING` orders atomically via `FOR UPDATE SKIP LOCKED`, renews leases, verifies `leaseToken` on every write, skips already `ACTIVE` mailboxes, and recovers expired leases (`PROVISIONING -> FAILED`).

## Verification Commands
- `npm run lint` — TypeScript typecheck
- `npm run test:unit` — State-machine unit tests (no database)
- `npm run test:integration` — API and worker tests against real PostgreSQL schemas
- `npm test` — Full test suite
- `npm run build` — Vite production bundle
- `npm run seed` — Run schema migrations and seed demo accounts/orders
- `npm run worker` — Start standalone background worker process

## Environment
- Load `.env.local` first, then `.env`, via `src/config/env.ts`.
- `DATABASE_URL` (pooled) is used by the app; `DATABASE_URL_UNPOOLED` (direct) is used for migrations and tests.
- Never commit `.env.local`; it is gitignored along with `.neon`.
