import '../config/env';
import {
  closeSharedDatabase,
  getDatabase,
  runMigrations,
  seedDatabase,
} from '../features/orders/infrastructure/db/database';
import { OrderRepository } from '../features/orders/infrastructure/repositories/order.repository';
import { OrderWorker } from './order-worker';

async function main(): Promise<void> {
  const db = getDatabase();
  await runMigrations();

  const shouldSeed =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_SEED === 'true';
  if (shouldSeed) {
    await seedDatabase(db, { includeSampleOrders: false });
  }

  const repository = new OrderRepository(db);
  const worker = new OrderWorker(repository, {
    workerId: process.env.WORKER_ID,
    pollIntervalMs: Number(process.env.WORKER_POLL_INTERVAL_MS ?? 1000),
    leaseDurationMs: Number(process.env.WORKER_LEASE_DURATION_MS ?? 30000),
  });

  const handleSignal = async (signal: string) => {
    console.log(`[worker] Received ${signal}, shutting down gracefully...`);
    await worker.stop();
    await closeSharedDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void handleSignal('SIGINT');
  });
  process.on('SIGTERM', () => {
    void handleSignal('SIGTERM');
  });

  await worker.start();
}

main().catch((err) => {
  console.error('[worker] Fatal error:', err);
  process.exit(1);
});
