import './src/config/env';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express, { type Express } from 'express';
import {
  closeSharedDatabase,
  getDatabase,
  runMigrations,
  seedDatabase,
} from './src/features/orders/infrastructure/db/database';
import { OrderRepository } from './src/features/orders/infrastructure/repositories/order.repository';
import { errorMiddleware } from './src/server/api/api-response';
import { createAuthRouter } from './src/server/routes/auth.routes';
import { createOrdersRouter } from './src/server/routes/orders.routes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApiApp(repository: OrderRepository): Express {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use('/api/auth', createAuthRouter(repository));
  app.use('/api/orders', createOrdersRouter(repository));
  app.use(errorMiddleware);

  return app;
}

function spawnStandaloneWorkerProcess(): ChildProcess | null {
  if (process.env.DISABLE_EMBEDDED_WORKER === 'true') {
    return null;
  }

  const workerEntry = path.resolve(__dirname, 'src/worker/index.ts');
  const tsxCli = path.resolve(__dirname, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const useTsxCli = fs.existsSync(tsxCli);

  const command = useTsxCli ? process.execPath : tsxCli;
  const args = useTsxCli ? [tsxCli, workerEntry] : [workerEntry];

  const child = spawn(command, args, {
    stdio: 'inherit',
    env: process.env,
  });

  child.on('error', (err) => {
    console.warn(`[server] Failed to spawn background worker: ${err.message}`);
  });
  child.on('exit', (code, signal) => {
    if (code !== null && code !== 0) {
      console.warn(`[server] Background worker exited (code=${code}, signal=${signal})`);
    }
  });

  return child;
}

async function startServer(): Promise<void> {
  const db = getDatabase();
  await runMigrations();
  const shouldSeed =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_SEED === 'true';
  if (shouldSeed) {
    await seedDatabase(db, { includeSampleOrders: false });
  }

  const repository = new OrderRepository(db);
  const app = createApiApp(repository);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const workerProcess = spawnStandaloneWorkerProcess();
  const port = Number(process.env.PORT ?? 3000);

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Mailbox Order Manager listening on http://0.0.0.0:${port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[server] Received ${signal}, closing HTTP server and worker...`);
    if (workerProcess && !workerProcess.killed) {
      workerProcess.kill('SIGTERM');
    }
    server.close(() => {
      void closeSharedDatabase().finally(() => process.exit(0));
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

const isEntrypoint =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('[server] Failed to start:', err);
    process.exit(1);
  });
}
