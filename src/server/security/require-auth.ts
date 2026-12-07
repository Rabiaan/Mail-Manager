import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../../features/orders/domain/order.errors';
import { Role, UserPublic } from '../../features/orders/domain/order.types';
import { OrderRepository } from '../../features/orders/infrastructure/repositories/order.repository';
import { verifySessionToken } from '../auth/session';

export interface AuthenticatedRequest extends Request {
  user?: UserPublic;
}

export function createRequireAuth(repository: OrderRepository) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing Bearer authorization header.');
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('Empty authorization token.');
      }

      req.user = await verifySessionToken(token, repository);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...allowedRoles: Role[]) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient permissions for this resource.'));
      return;
    }

    next();
  };
}
