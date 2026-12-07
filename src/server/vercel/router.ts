import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../app';
import { getDatabase } from '../../features/orders/infrastructure/db/database';
import { OrderRepository } from '../../features/orders/infrastructure/repositories/order.repository';

const app = createApiApp(new OrderRepository(getDatabase()));

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  app(req as never, res as never);
}
