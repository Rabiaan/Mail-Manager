import {
  OrderDetail,
  OrderRecord,
  PaginatedOrdersResult,
  UserPublic,
  UserRecord,
} from '../../domain/order.types';

export interface PublicOrderDto {
  id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  domain: string;
  provider: OrderRecord['provider'];
  mailboxCount: number;
  status: OrderRecord['status'];
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface PublicOrderDetailDto extends PublicOrderDto {
  mailboxes: OrderDetail['mailboxes'];
  auditLogs: OrderDetail['auditLogs'];
}

export function serializeUser(user: UserRecord): UserPublic {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function serializeOrder(order: OrderRecord): PublicOrderDto {
  return {
    id: order.id,
    customerId: order.customerId,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    domain: order.domain,
    provider: order.provider,
    mailboxCount: order.mailboxCount,
    status: order.status,
    idempotencyKey: order.idempotencyKey,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    completedAt: order.completedAt,
  };
}

export function serializeOrderDetail(order: OrderDetail): PublicOrderDetailDto {
  return {
    ...serializeOrder(order),
    mailboxes: order.mailboxes,
    auditLogs: order.auditLogs,
  };
}

export function serializePaginatedOrders(result: PaginatedOrdersResult) {
  return {
    orders: result.orders.map(serializeOrder),
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    totalPages: result.totalPages,
    counts: result.counts,
  };
}
