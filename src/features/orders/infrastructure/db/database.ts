import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  Client,
  Pool,
  type PoolClient,
  type PoolConfig,
} from 'pg';
import {
  MailboxStatus,
  OrderStatus,
  Provider,
  Role,
} from '../../domain/order.types';

export type DatabasePool = Pool;
export type Queryable = Pick<Pool | PoolClient, 'query'>;

const MIGRATION_LOCK_ID = 728192431;

function normalizeSslMode(connectionString: string): string {
  // `sslmode=require` is currently treated as verify-full by node-postgres but
  // will adopt weaker libpq semantics in pg v9. Pin verify-full explicitly so a
  // future driver upgrade cannot silently downgrade certificate verification.
  return connectionString
    .replace(/([?&])sslmode=require\b/gi, '$1sslmode=verify-full')
    .replace(/([?&])sslmode=prefer\b/gi, '$1sslmode=verify-full')
    .replace(/([?&])sslmode=verify-ca\b/gi, '$1sslmode=verify-full');
}

export function resolveConnectionString(useDirect = false): string {
  const pooled = process.env.DATABASE_URL?.trim();
  const direct =
    process.env.DATABASE_URL_UNPOOLED?.trim() ??
    process.env.DIRECT_DATABASE_URL?.trim();

  const chosen = useDirect ? direct || pooled : pooled || direct;
  if (!chosen) {
    throw new Error(
      'DATABASE_URL is not set. Run `neon env pull` or add the pooled Neon connection string to .env.local.',
    );
  }
  return normalizeSslMode(chosen);
}

export function buildSslConfig(): PoolConfig['ssl'] {
  const mode = (process.env.PGSSLMODE ?? '').trim().toLowerCase();
  if (mode === 'disable') {
    return false;
  }
  if (mode === 'no-verify') {
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

export function createPool(options: PoolConfig = {}): Pool {
  return new Pool({
    connectionString: resolveConnectionString(false),
    ssl: buildSslConfig(),
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ...options,
  });
}

let sharedPool: Pool | null = null;

export function getDatabase(): Pool {
  if (!sharedPool) {
    sharedPool = createPool();
  }
  return sharedPool;
}

export async function closeSharedDatabase(): Promise<void> {
  if (!sharedPool) {
    return;
  }
  const pool = sharedPool;
  sharedPool = null;
  await pool.end();
}

export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

const MIGRATION_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'ADMIN')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (lower(email));`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    seq BIGSERIAL,
    customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    domain TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('GOOGLE', 'MICROSOFT')),
    mailbox_count INTEGER NOT NULL CHECK (mailbox_count >= 1 AND mailbox_count <= 50),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED')),
    idempotency_key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    lease_token TEXT,
    worker_id TEXT,
    lease_expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT,
    UNIQUE (customer_id, idempotency_key)
  );`,
  `CREATE TABLE IF NOT EXISTS mailboxes (
    id TEXT PRIMARY KEY,
    seq BIGSERIAL,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    mailbox_index INTEGER NOT NULL,
    email_address TEXT NOT NULL,
    stable_idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED')),
    error_message TEXT,
    provider_reference TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (order_id, mailbox_index)
  );`,
  `CREATE TABLE IF NOT EXISTS order_audit_logs (
    id TEXT PRIMARY KEY,
    seq BIGSERIAL,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    previous_status TEXT CHECK (previous_status IS NULL OR previous_status IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED')),
    new_status TEXT NOT NULL CHECK (new_status IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED')),
    reason TEXT NOT NULL,
    metadata_json TEXT,
    created_at TEXT NOT NULL
  );`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS seq BIGSERIAL;`,
  `ALTER TABLE mailboxes ADD COLUMN IF NOT EXISTS seq BIGSERIAL;`,
  `ALTER TABLE order_audit_logs ADD COLUMN IF NOT EXISTS seq BIGSERIAL;`,
  `CREATE INDEX IF NOT EXISTS idx_orders_status_seq ON orders (status, seq);`,
  `CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders (customer_id, created_at);`,
  `CREATE INDEX IF NOT EXISTS idx_orders_lease_expires ON orders (lease_expires_at);`,
  `CREATE INDEX IF NOT EXISTS idx_mailboxes_order ON mailboxes (order_id, mailbox_index);`,
  `CREATE INDEX IF NOT EXISTS idx_audit_order_seq ON order_audit_logs (order_id, seq);`,
];

/**
 * Applies idempotent schema migrations.
 *
 * Pass a client/pool (for isolated test schemas) or omit it to open a direct
 * (unpooled) connection. DDL is serialized with a transaction-scoped advisory
 * lock so the web server and worker can start concurrently.
 */
export async function runMigrations(
  executor?: Queryable,
  directConnection = true,
): Promise<void> {
  const ownsClient = !executor;
  const client = executor ?? new Client({
    connectionString: resolveConnectionString(directConnection),
    ssl: buildSslConfig(),
  });

  if (ownsClient) {
    await (client as Client).connect();
  }

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    for (const statement of MIGRATION_STATEMENTS) {
      await client.query(statement);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(
      () => undefined,
    );
    if (ownsClient) {
      await (client as Client).end();
    }
  }
}

export interface SeedOptions {
  includeSampleOrders?: boolean;
}

export const DEV_SEED_USERS = [
  {
    id: 'usr_admin_elena',
    name: 'Elena Vance',
    email: 'admin@mailboxops.test',
    password: 'AdminPass123!',
    role: Role.ADMIN,
  },
  {
    id: 'usr_cust_acme',
    name: 'Marcus Chen (Acme Corp)',
    email: 'customer1@acme.test',
    password: 'CustomerPass123!',
    role: Role.CUSTOMER,
  },
  {
    id: 'usr_cust_globex',
    name: 'Priya Nair (Globex Inc)',
    email: 'customer2@globex.test',
    password: 'CustomerPass123!',
    role: Role.CUSTOMER,
  },
] as const;

export async function seedDatabase(
  pool: Pool,
  options: SeedOptions = {},
): Promise<void> {
  const { includeSampleOrders = false } = options;
  const now = new Date().toISOString();
  const passwordHashes = await Promise.all(
    DEV_SEED_USERS.map((account) => bcrypt.hash(account.password, 10)),
  );

  await withTransaction(pool, async (client) => {
    for (let i = 0; i < DEV_SEED_USERS.length; i += 1) {
      const account = DEV_SEED_USERS[i]!;
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE lower(email) = lower($1)',
        [account.email],
      );
      if (existing.rowCount === 0) {
        await client.query(
          `INSERT INTO users (id, name, email, password_hash, role, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT DO NOTHING`,
          [
            account.id,
            account.name,
            account.email,
            passwordHashes[i]!,
            account.role,
            now,
            now,
          ],
        );
      }
    }

    if (!includeSampleOrders) {
      return;
    }

    const orderCountRow = await client.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM orders',
    );
    if ((orderCountRow.rows[0]?.count ?? 0) > 0) {
      return;
    }

    const insertOrder = `INSERT INTO orders (
      id, customer_id, domain, provider, mailbox_count, status,
      idempotency_key, request_hash, lease_token, worker_id, lease_expires_at,
      created_at, updated_at, completed_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, NULL, NULL, $9, $10, $11)
    ON CONFLICT (id) DO NOTHING`;

    const insertMailbox = `INSERT INTO mailboxes (
      id, order_id, mailbox_index, email_address, stable_idempotency_key,
      status, error_message, provider_reference, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (id) DO NOTHING`;

    const insertAudit = `INSERT INTO order_audit_logs (
      id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (id) DO NOTHING`;

    const t1 = new Date(Date.now() - 1000 * 60 * 90).toISOString();
    const t2 = new Date(Date.now() - 1000 * 60 * 89).toISOString();
    const t3 = new Date(Date.now() - 1000 * 60 * 88).toISOString();

    const ord1 = 'ord_seed_acme_active';
    await client.query(insertOrder, [
      ord1,
      'usr_cust_acme',
      'outreach-acme.com',
      Provider.GOOGLE,
      3,
      OrderStatus.ACTIVE,
      'seed-key-acme-1',
      crypto.createHash('sha256').update('outreach-acme.com|GOOGLE|3').digest('hex'),
      t1,
      t3,
      t3,
    ]);
    for (let i = 1; i <= 3; i += 1) {
      const idx = String(i).padStart(2, '0');
      await client.query(insertMailbox, [
        `mb_seed_1_${i}`,
        ord1,
        i,
        `inbox${idx}@outreach-acme.com`,
        `${ord1}:mb:${i}`,
        MailboxStatus.ACTIVE,
        null,
        `gws-seeded-${i}01a`,
        t1,
        t3,
      ]);
    }
    await client.query(insertAudit, [
      'aud_seed_1_a',
      ord1,
      'usr_cust_acme',
      null,
      OrderStatus.PENDING,
      'Order created by customer',
      null,
      t1,
    ]);
    await client.query(insertAudit, [
      'aud_seed_1_b',
      ord1,
      null,
      OrderStatus.PENDING,
      OrderStatus.PROVISIONING,
      'Claimed by provisioning worker',
      JSON.stringify({ workerId: 'worker-seed' }),
      t2,
    ]);
    await client.query(insertAudit, [
      'aud_seed_1_c',
      ord1,
      null,
      OrderStatus.PROVISIONING,
      OrderStatus.ACTIVE,
      'All 3 mailboxes provisioned successfully',
      null,
      t3,
    ]);

    const t4 = new Date(Date.now() - 1000 * 60 * 45).toISOString();
    const t5 = new Date(Date.now() - 1000 * 60 * 44).toISOString();
    const t6 = new Date(Date.now() - 1000 * 60 * 43).toISOString();
    const ord2 = 'ord_seed_acme_failed';
    await client.query(insertOrder, [
      ord2,
      'usr_cust_acme',
      'mail-acme.io',
      Provider.MICROSOFT,
      3,
      OrderStatus.FAILED,
      'seed-key-acme-2',
      crypto.createHash('sha256').update('mail-acme.io|MICROSOFT|3').digest('hex'),
      t4,
      t6,
      null,
    ]);
    await client.query(insertMailbox, [
      'mb_seed_2_1',
      ord2,
      1,
      'inbox01@mail-acme.io',
      `${ord2}:mb:1`,
      MailboxStatus.ACTIVE,
      null,
      'm365-seeded-201a',
      t4,
      t6,
    ]);
    await client.query(insertMailbox, [
      'mb_seed_2_2',
      ord2,
      2,
      'inbox02@mail-acme.io',
      `${ord2}:mb:2`,
      MailboxStatus.ACTIVE,
      null,
      'm365-seeded-202b',
      t4,
      t6,
    ]);
    await client.query(insertMailbox, [
      'mb_seed_2_3',
      ord2,
      3,
      'inbox03@mail-acme.io',
      `${ord2}:mb:3`,
      MailboxStatus.FAILED,
      'Upstream Exchange Online tenant throttling (429)',
      null,
      t4,
      t6,
    ]);
    await client.query(insertAudit, [
      'aud_seed_2_a',
      ord2,
      'usr_cust_acme',
      null,
      OrderStatus.PENDING,
      'Order created by customer',
      null,
      t4,
    ]);
    await client.query(insertAudit, [
      'aud_seed_2_b',
      ord2,
      null,
      OrderStatus.PENDING,
      OrderStatus.PROVISIONING,
      'Claimed by provisioning worker',
      JSON.stringify({ workerId: 'worker-seed' }),
      t5,
    ]);
    await client.query(insertAudit, [
      'aud_seed_2_c',
      ord2,
      null,
      OrderStatus.PROVISIONING,
      OrderStatus.FAILED,
      'Provisioning completed with 1 failed mailbox (2 active preserved)',
      JSON.stringify({ activeCount: 2, failedCount: 1 }),
      t6,
    ]);

    const t7 = new Date(Date.now() - 1000 * 60 * 25).toISOString();
    const t8 = new Date(Date.now() - 1000 * 60 * 24).toISOString();
    const t9 = new Date(Date.now() - 1000 * 60 * 23).toISOString();
    const ord3 = 'ord_seed_globex_active';
    await client.query(insertOrder, [
      ord3,
      'usr_cust_globex',
      'send-globex.org',
      Provider.MICROSOFT,
      2,
      OrderStatus.ACTIVE,
      'seed-key-globex-1',
      crypto.createHash('sha256').update('send-globex.org|MICROSOFT|2').digest('hex'),
      t7,
      t9,
      t9,
    ]);
    await client.query(insertMailbox, [
      'mb_seed_3_1',
      ord3,
      1,
      'inbox01@send-globex.org',
      `${ord3}:mb:1`,
      MailboxStatus.ACTIVE,
      null,
      'm365-seeded-301a',
      t7,
      t9,
    ]);
    await client.query(insertMailbox, [
      'mb_seed_3_2',
      ord3,
      2,
      'inbox02@send-globex.org',
      `${ord3}:mb:2`,
      MailboxStatus.ACTIVE,
      null,
      'm365-seeded-302b',
      t7,
      t9,
    ]);
    await client.query(insertAudit, [
      'aud_seed_3_a',
      ord3,
      'usr_cust_globex',
      null,
      OrderStatus.PENDING,
      'Order created by customer',
      null,
      t7,
    ]);
    await client.query(insertAudit, [
      'aud_seed_3_b',
      ord3,
      null,
      OrderStatus.PENDING,
      OrderStatus.PROVISIONING,
      'Claimed by provisioning worker',
      JSON.stringify({ workerId: 'worker-seed' }),
      t8,
    ]);
    await client.query(insertAudit, [
      'aud_seed_3_c',
      ord3,
      null,
      OrderStatus.PROVISIONING,
      OrderStatus.ACTIVE,
      'All 2 mailboxes provisioned successfully',
      null,
      t9,
    ]);
  });
}
