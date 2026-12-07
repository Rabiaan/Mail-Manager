# Mailbox Order Manager — Project Summary

## What it is
Mailbox Order Manager is an internal operations portal for ordering, provisioning, and managing pre-warmed **Google Workspace** and **Microsoft 365** mailboxes.

## What it does / what it’s used for
- Lets **customers** sign in, create mailbox orders, and track their own order/mailbox status.
- Lets **admins** view all orders, filter/paginate them, inspect details/audit history, and retry failed orders.
- Runs a **background worker** that provisions mailboxes asynchronously and safely (claiming work, handling retries/leases, and recording progress).

## Core capabilities
- **Role-based access:** `CUSTOMER` and `ADMIN` sessions with server-side authentication/authorization and customer ownership checks.
- **Order creation:** Validates domain, provider (`GOOGLE` / `MICROSOFT`), and mailbox count (1–50). Supports idempotent order creation to prevent duplicate orders on retries.
- **Order lifecycle/state machine:** `PENDING -> PROVISIONING -> ACTIVE | FAILED`, with admin-only retry (`FAILED -> PENDING`).
- **Provisioning worker:** Separate Node.js process (`npm run worker`) that claims orders atomically in PostgreSQL, uses lease tokens, and preserves partial mailbox successes.
- **Auditability:** State transitions and provisioning actions are recorded for traceability.

## Tech stack
- **Frontend:** React 19, Vite, Tailwind CSS, Lucide
- **Backend:** Express + TypeScript (strict), Zod validation
- **Database:** PostgreSQL (Neon), migrations/seeding scripts
- **Worker:** Standalone Node.js/TSX process
- **Testing:** Vitest (unit + integration)

## Quick start (local)
1. Copy env file: `cp .env.example .env.local` and set `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `SESSION_SECRET`.
2. Install and seed: `npm install` then `npm run seed`.
3. Run app: `npm run dev` (opens on `http://localhost:3000`).
4. Optional: run worker separately with `npm run worker`.

## Seeded demo accounts (dev)
- Customer: `customer1@acme.test` / `CustomerPass123!`
- Customer: `customer2@globex.test` / `CustomerPass123!`
- Admin: `admin@mailboxops.test` / `AdminPass123!`

## Notes
- This is an internal/demo-oriented build; see `README.md` for known limitations (no MFA/rate limiting/token revocation, in-memory client session, etc.).
