import express, { type Express } from 'express';
import { errorMiddleware } from './api/api-response';
import { createAuthRouter } from './routes/auth.routes';
import { createOrdersRouter } from './routes/orders.routes';
import { OrderRepository } from '../features/orders/infrastructure/repositories/order.repository';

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
