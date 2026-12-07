import { ForbiddenError } from '../../domain/order.errors';
import { OrderDetail, Role } from '../../domain/order.types';
import { OrderRepository } from '../../infrastructure/repositories/order.repository';
import { AuthActor } from './get-order.service';

export class RetryOrderService {
  constructor(private readonly repository: OrderRepository) {}

  async execute(orderId: string, actor: AuthActor): Promise<OrderDetail> {
    if (actor.role !== Role.ADMIN) {
      throw new ForbiddenError('Only administrators may retry failed orders.');
    }

    return this.repository.retryFailedOrder(orderId, actor.id);
  }
}
