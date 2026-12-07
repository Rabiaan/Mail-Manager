import { Router } from 'express';
import { CreateOrderService } from '../../features/orders/application/services/create-order.service';
import { GetOrderService } from '../../features/orders/application/services/get-order.service';
import { RetryOrderService } from '../../features/orders/application/services/retry-order.service';
import { UnauthorizedError, ValidationError } from '../../features/orders/domain/order.errors';
import { Role } from '../../features/orders/domain/order.types';
import { OrderRepository } from '../../features/orders/infrastructure/repositories/order.repository';
import {
  serializeOrderDetail,
  serializePaginatedOrders,
} from '../../features/orders/presentation/serializers/order.serializer';
import {
  createOrderSchema,
  idempotencyKeySchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
} from '../../features/orders/presentation/validators/order.schema';
import {
  AuthenticatedRequest,
  createRequireAuth,
  requireRole,
} from '../security/require-auth';
import { OrderWorker } from '../../worker/order-worker';

export function createOrdersRouter(repository: OrderRepository): Router {
  const router = Router();
  const requireAuth = createRequireAuth(repository);
  const createOrderService = new CreateOrderService(repository);
  const getOrderService = new GetOrderService(repository);
  const retryOrderService = new RetryOrderService(repository);
  const stepWorker = new OrderWorker(repository, {
    workerId: 'on-demand-http',
    leaseDurationMs: Number(process.env.WORKER_LEASE_DURATION_MS ?? 600_000),
  });

  router.use(requireAuth);

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const query = listOrdersQuerySchema.parse(req.query);
      const result = await getOrderService.list(query, {
        id: req.user.id,
        role: req.user.role,
      });
      res.status(200).json(serializePaginatedOrders(result));
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }

      const rawKey = req.header('Idempotency-Key');
      if (!rawKey) {
        throw new ValidationError('Idempotency-Key header is required.');
      }

      const idempotencyKey = idempotencyKeySchema.parse(rawKey);
      const body = createOrderSchema.parse(req.body);

      const { order, created } = await createOrderService.execute({
        customerId: req.user.id,
        domain: body.domain,
        provider: body.provider,
        mailboxCount: body.mailboxCount,
        idempotencyKey,
      });

      res.status(created ? 201 : 200).json({
        order: serializeOrderDetail(order),
        idempotentReplay: !created,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:orderId', async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const orderId = orderIdParamSchema.parse(req.params.orderId);
      const order = await getOrderService.getById(orderId, {
        id: req.user.id,
        role: req.user.role,
      });
      res.status(200).json({ order: serializeOrderDetail(order) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:orderId/process', async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const orderId = orderIdParamSchema.parse(req.params.orderId);

      // Authorization and ownership are enforced by the same read path as GET /:orderId.
      await getOrderService.getById(orderId, {
        id: req.user.id,
        role: req.user.role,
      });

      const processing = await stepWorker.runStep(orderId, { maxMailboxes: 1 });
      const order = await getOrderService.getById(orderId, {
        id: req.user.id,
        role: req.user.role,
      });

      res.status(200).json({
        order: serializeOrderDetail(order),
        processing,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:orderId/retry',
    requireRole(Role.ADMIN),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) {
          throw new UnauthorizedError();
        }
        const orderId = orderIdParamSchema.parse(req.params.orderId);
        const order = await retryOrderService.execute(orderId, {
          id: req.user.id,
          role: req.user.role,
        });
        res.status(200).json({ order: serializeOrderDetail(order) });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
