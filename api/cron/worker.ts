import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getDatabase } from '../../src/features/orders/infrastructure/db/database';
import { OrderRepository } from '../../src/features/orders/infrastructure/repositories/order.repository';
import { OrderWorker } from '../../src/worker/order-worker';

const MAX_RUNTIME_MS = Number(process.env.CRON_MAX_RUNTIME_MS ?? 240_000);
const LEASE_DURATION_MS = Number(process.env.WORKER_LEASE_DURATION_MS ?? 600_000);

let worker: OrderWorker | null = null;

function getWorker(): OrderWorker {
  if (!worker) {
    worker = new OrderWorker(new OrderRepository(getDatabase()), {
      workerId: 'vercel-cron',
      leaseDurationMs: LEASE_DURATION_MS,
      logger: (message, meta) => {
        console.log(`[cron] ${message}`, meta ?? {});
      },
    });
  }
  return worker;
}

function isAuthorized(header: string | string[] | undefined): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || typeof header !== 'string') return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return;
  }

  if (!isAuthorized(req.headers.authorization)) {
    sendJson(res, 401, { error: 'unauthorized' });
    return;
  }

  const startedAt = Date.now();
  const results: Array<{ claimedOrderId: string | null; recoveredCount: number }> = [];

  try {
    while (Date.now() - startedAt < MAX_RUNTIME_MS) {
      const result = await getWorker().runSingleCycle();
      results.push(result);
      if (!result.claimedOrderId) break;
    }
    sendJson(res, 200, { ok: true, results });
  } catch (err) {
    console.error('[cron] worker tick failed', err);
    sendJson(res, 500, { ok: false, error: 'worker_failed' });
  }
}
