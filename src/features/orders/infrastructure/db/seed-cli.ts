import '../../../../config/env';
import {
  closeSharedDatabase,
  getDatabase,
  runMigrations,
  seedDatabase,
} from './database';

async function main(): Promise<void> {
  const db = getDatabase();
  await runMigrations();
  await seedDatabase(db, { includeSampleOrders: true });
  await closeSharedDatabase();
  console.log('Database migrations and seed completed successfully.');
}

main().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
