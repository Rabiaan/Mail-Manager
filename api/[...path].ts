import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../src/server/app';
import { getDatabase } from '../src/features/orders/infrastructure/db/database';
import { OrderRepository } from '../src/features/orders/infrastructure/repositories/order.repository';

const app = createApiApp(new OrderRepository(getDatabase()));

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  app(req as never, res as never);
}
