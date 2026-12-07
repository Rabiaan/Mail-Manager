# Mailbox Order Manager

Internal operations portal for ordering, provisioning, and managing pre-warmed **Google Workspace** and **Microsoft 365** mailboxes.

## Features

- **Role-Based Authentication (`CUSTOMER` & `ADMIN`)**: Server-verified HMAC-SHA256 Bearer sessions with `bcryptjs` password hashing and server-enforced customer ownership (`IDOR` protection).
- **Idempotent Order Creation (`POST /api/orders`)**: Validates domains, provider (`GOOGLE` / `MICROSOFT`), and mailbox count (`1–50`) using Zod. Scopes `Idempotency-Key` per customer with SHA-256 canonical request hashing (`200` replay on identical payload, `409 Conflict` on altered payload, database unique-constraint race protection).
- **Strict Order State Machine & Atomic Audit Log**: Enforces `PENDING -> PROVISIONING -> ACTIVE | FAILED` and admin-only `FAILED -> PENDING` retries, persisting every transition and audit record in a single database transaction.
- **Standalone Background Worker (`npm run worker`)**: Separate Node.js process claiming orders atomically with PostgreSQL `FOR UPDATE SKIP LOCKED`, holding cryptographic lease tokens, renewing leases per mailbox, fencing stale workers, preserving partial mailbox successes, and recovering expired leases.
- **Customer & Admin Consoles**: Customer dashboard, create-order form with retry-safe idempotency keys, per-mailbox status & audit detail view, and admin console with status/provider filters, pagination, and failed-order retry confirmation.

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, Lucide Icons
- **Backend API:** Express, TypeScript (`strict: true`), Zod, `bcryptjs`
- **Database:** PostgreSQL 18 on Neon (`pg` driver, ACID transactions, `FOR UPDATE SKIP LOCKED`, advisory-locked migrations)
- **Worker:** Standalone Node.js process (`tsx src/worker/index.ts`)
- **Testing:** Vitest (unit + integration against a real Neon PostgreSQL schema)

## Getting Started

### Prerequisites
- Node.js 20+ (tested on v22)
- npm
- A PostgreSQL 14+ database (the project is developed against Neon PostgreSQL 18)

### Setup & Run

1. Create the environment file and fill in your database credentials:

```bash
cp .env.example .env.local
```

```dotenv
DATABASE_URL=postgres://USER:PASSWORD@HOST/DB?sslmode=require          # pooled connection
DATABASE_URL_UNPOOLED=postgres://USER:PASSWORD@HOST/DB?sslmode=require # direct connection (migrations)
SESSION_SECRET=<at least 32 random characters>
```

2. Install, migrate/seed, and start:

```bash
npm install
npm run seed
npm run dev
```

Open `http://localhost:3000`.

By default, `npm run dev` spawns `src/worker/index.ts` as a separate OS child process so orders process automatically in preview. To run the worker manually in a separate terminal (or start multiple workers):

```bash
# Terminal 1 (web server only)
DISABLE_EMBEDDED_WORKER=true npm run dev

# Terminal 2 (standalone worker 1)
WORKER_ID=worker-1 npm run worker

# Terminal 3 (optional standalone worker 2)
WORKER_ID=worker-2 npm run worker
```

On Windows PowerShell, set variables with `$env:DISABLE_EMBEDDED_WORKER = "true"` before the command.

## Development Seed Accounts

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| `CUSTOMER` | `customer1@acme.test` | `CustomerPass123!` | Acme Corp (seeded active & failed partial orders after `npm run seed`) |
| `CUSTOMER` | `customer2@globex.test` | `CustomerPass123!` | Globex Inc (isolated tenant) |
| `ADMIN` | `admin@mailboxops.test` | `AdminPass123!` | Operations Admin (global view & retry) |

Quick 1-click sign-in buttons for these seeded accounts are available on the sign-in screen. Seeding demo users is skipped when `NODE_ENV=production` unless `ALLOW_DEV_SEED=true` is explicitly set (local demos only).

## Verification Commands

```bash
npm run lint              # Strict TypeScript typecheck (tsc --noEmit)
npm run test:unit         # State machine unit tests (no database required)
npm run test:integration  # API + worker tests against isolated PostgreSQL schemas
npm test                  # Full Vitest suite
npm run build             # Vite production build
```

Integration tests create a temporary schema per test file, run migrations, and drop the schema afterwards. They use `DATABASE_URL_UNPOOLED` (or `TEST_DATABASE_URL`) so the session-level `search_path` option is allowed.

## Known Limitations

- **Provider Idempotency Window**: Database leases prevent two workers from claiming the same order concurrently, and each mailbox passes a `stableIdempotencyKey` to the provider strategy. However, if a worker crashes *after* an external provider call succeeds and *before* committing the result to the database, DB locking alone cannot prevent duplicate external calls without real provider-side idempotency or reconciliation.
- **In-Memory Client Session**: Bearer tokens are held in React memory (not `localStorage`), so a full browser refresh prompts sign-in again. Tokens expire after 12 hours and are signed with `SESSION_SECRET`.
- **No Rate Limiting / MFA / Token Revocation**: This assessment build does not include per-IP rate limiting, CAPTCHA, MFA, or a server-side token revocation list. Add these before any public deployment.
- **No Row-Level Security**: Authorization is enforced in the application layer by the single trusted API role. RLS would be added if the database were exposed to additional clients.
- **Demo video**: Not yet recorded.
