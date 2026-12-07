export type Role = 'CUSTOMER' | 'ADMIN';
export type Provider = 'GOOGLE' | 'MICROSOFT';
export type OrderStatus = 'PENDING' | 'PROVISIONING' | 'ACTIVE' | 'FAILED';
export type MailboxStatus = 'PENDING' | 'PROVISIONING' | 'ACTIVE' | 'FAILED';

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface MailboxDto {
  id: string;
  orderId: string;
  mailboxIndex: number;
  emailAddress: string;
  stableIdempotencyKey: string;
  status: MailboxStatus;
  errorMessage: string | null;
  providerReference: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderAuditLogDto {
  id: string;
  orderId: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  previousStatus: OrderStatus | null;
  newStatus: OrderStatus;
  reason: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface OrderDto {
  id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  status: OrderStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface OrderDetailDto extends OrderDto {
  mailboxes: MailboxDto[];
  auditLogs: OrderAuditLogDto[];
}

export interface OrderSummaryCountsDto {
  total: number;
  pending: number;
  provisioning: number;
  active: number;
  failed: number;
}

export interface PaginatedOrdersDto {
  orders: OrderDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: OrderSummaryCountsDto;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: Array<{ path?: string; message?: string }>;
  };
}
