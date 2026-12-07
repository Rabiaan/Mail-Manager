export enum Role {
  CUSTOMER = 'CUSTOMER',
  ADMIN = 'ADMIN',
}

export enum Provider {
  GOOGLE = 'GOOGLE',
  MICROSOFT = 'MICROSOFT',
}

export enum OrderStatus {
  PENDING = 'PENDING',
  PROVISIONING = 'PROVISIONING',
  ACTIVE = 'ACTIVE',
  FAILED = 'FAILED',
}

export enum MailboxStatus {
  PENDING = 'PENDING',
  PROVISIONING = 'PROVISIONING',
  ACTIVE = 'ACTIVE',
  FAILED = 'FAILED',
}

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface UserRecord extends UserPublic {
  passwordHash: string;
  updatedAt: string;
}

export interface MailboxRecord {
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

export interface OrderAuditLogRecord {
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

export interface OrderRecord {
  id: string;
  customerId: string;
  customerName?: string;
  customerEmail?: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  status: OrderStatus;
  idempotencyKey: string;
  requestHash: string;
  leaseToken: string | null;
  workerId: string | null;
  leaseExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface OrderDetail extends OrderRecord {
  mailboxes: MailboxRecord[];
  auditLogs: OrderAuditLogRecord[];
}

export interface OrderSummaryCounts {
  total: number;
  pending: number;
  provisioning: number;
  active: number;
  failed: number;
}

export interface ListOrdersFilter {
  customerId?: string;
  status?: OrderStatus;
  provider?: Provider;
  page: number;
  pageSize: number;
}

export interface PaginatedOrdersResult {
  orders: OrderRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: OrderSummaryCounts;
}
