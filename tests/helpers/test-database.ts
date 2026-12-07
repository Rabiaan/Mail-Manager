import '../../src/config/env';
import { randomBytes } from 'node:crypto';
import { Client, type Pool } from 'pg';
import {
  buildSslConfig,
  createPool,
  resolveConnectionString,
  runMigrations,
  seedDatabase,
} from '../../src/features/orders/infrastructure/db/database';

export interface TestDatabase {
  pool: Pool;
  schema: string;
  cleanup(): Promise<void>;
}

function assertSafeSchemaName(schema: string): void {
  if (!/^mom_test_[a-z0-9_]+$/.test(schema)) {
    throw new Error(`Refusing to use unsafe schema name: ${schema}`);
  }
}

async function withAdminClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({
    connectionString: resolveConnectionString(true),
    ssl: buildSslConfig(),
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Creates an isolated Postgres schema for a single test file so integration
 * tests never touch shared tables and can run in parallel.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const schema = `mom_test_${Date.now()}_${randomBytes(4).toString('hex')}`;
  assertSafeSchemaName(schema);

  await withAdminClient((client) => client.query(`CREATE SCHEMA "${schema}"`));

  const pool = createPool({
    // Neon's pooled endpoint (PgBouncer) rejects the `options` startup parameter,
    // so tests connect directly (unpooled) to set a per-session search_path.
    connectionString: resolveConnectionString(true),
    max: 5,
    options: `-c search_path=${schema}`,
  });

  const client = await pool.connect();
  try {
    await runMigrations(client);
  } finally {
    client.release();
  }

  await seedDatabase(pool, { includeSampleOrders: false });

  return {
    pool,
    schema,
    cleanup: async () => {
      await pool.end();
      assertSafeSchemaName(schema);
      await withAdminClient((admin) =>
        admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`),
      );
    },
  };
}
