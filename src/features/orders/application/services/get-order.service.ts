import { ForbiddenError, NotFoundError } from '../../domain/order.errors';
import {
  OrderDetail,
  OrderStatus,
  PaginatedOrdersResult,
  Provider,
  Role,
} from '../../domain/order.types';
import { OrderRepository } from '../../infrastructure/repositories/order.repository';

export interface AuthActor {
  id: string;
  role: Role;
}

export interface GetOrdersQuery {
  status?: OrderStatus;
  provider?: Provider;
  page: number;
  pageSize: number;
}

export class GetOrderService {
  constructor(private readonly repository: OrderRepository) {}

  async getById(orderId: string, actor: AuthActor): Promise<OrderDetail> {
    const order = await this.repository.findOrderById(orderId);
    if (!order) {
      throw new NotFoundError('Order not found.');
    }

    if (actor.role !== Role.ADMIN && order.customerId !== actor.id) {
      throw new ForbiddenError('You do not have access to this order.');
    }

    return order;
  }

  async list(query: GetOrdersQuery, actor: AuthActor): Promise<PaginatedOrdersResult> {
    return this.repository.listOrders({
      customerId: actor.role === Role.ADMIN ? undefined : actor.id,
      status: query.status,
      provider: query.provider,
      page: query.page,
      pageSize: query.pageSize,
    });
  }
}
