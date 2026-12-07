import { Router } from 'express';
import { OrderRepository } from '../../features/orders/infrastructure/repositories/order.repository';
import { loginSchema } from '../../features/orders/presentation/validators/order.schema';
import { authenticateWithCredentials } from '../auth/session';
import { AuthenticatedRequest, createRequireAuth } from '../security/require-auth';

export function createAuthRouter(repository: OrderRepository): Router {
  const router = Router();
  const requireAuth = createRequireAuth(repository);

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const session = await authenticateWithCredentials(
        parsed.email,
        parsed.password,
        repository,
      );
      res.status(200).json(session);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.status(200).json({ user: req.user });
  });

  router.post('/logout', requireAuth, (_req, res) => {
    res.status(200).json({ success: true });
  });

  return router;
}
