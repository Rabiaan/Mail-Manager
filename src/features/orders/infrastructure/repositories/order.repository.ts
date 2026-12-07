import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { Client } from 'pg';
import {
  assertOrderTransition,
  buildMailboxEmailAddress,
} from '../../domain/order-state-machine';
import {
  ConflictError,
  NotFoundError,
} from '../../domain/order.errors';
import {
  ListOrdersFilter,
  MailboxRecord,
  MailboxStatus,
  OrderAuditLogRecord,
  OrderDetail,
  OrderRecord,
  OrderStatus,
  OrderSummaryCounts,
  PaginatedOrdersResult,
  Provider,
  Role,
  UserRecord,
} from '../../domain/order.types';
import {
  buildSslConfig,
  resolveConnectionString,
  withTransaction,
} from '../db/database';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
  created_at: string;
  updated_at: string;
}

interface OrderRow {
  id: string;
  customer_id: string;
  customer_name?: string;
  customer_email?: string;
  domain: string;
  provider: Provider;
  mailbox_count: number;
  status: OrderStatus;
  idempotency_key: string;
  request_hash: string;
  lease_token: string | null;
  worker_id: string | null;
  lease_expires_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface MailboxRow {
  id: string;
  order_id: string;
  mailbox_index: number;
  email_address: string;
  stable_idempotency_key: string;
  status: MailboxStatus;
  error_message: string | null;
  provider_reference: string | null;
  created_at: string;
  updated_at: string;
}

interface AuditRow {
  id: string;
  order_id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  reason: string;
  metadata_json: string | null;
  created_at: string;
}

export interface CreateOrderRepoInput {
  customerId: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  idempotencyKey: string;
  requestHash: string;
}

export interface CreateOrderRepoResult {
  order: OrderDetail;
  created: boolean;
}

export interface MailboxUpdatePayload {
  status: MailboxStatus.ACTIVE | MailboxStatus.FAILED;
  providerReference: string | null;
  errorMessage: string | null;
}

function mapUserRow(row: UserRow): UserRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOrderRow(row: OrderRow): OrderRecord {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    domain: row.domain,
    provider: row.provider,
    mailboxCount: row.mailbox_count,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    requestHash: row.request_hash,
    leaseToken: row.lease_token,
    workerId: row.worker_id,
    leaseExpiresAt: row.lease_expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

function mapMailboxRow(row: MailboxRow): MailboxRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    mailboxIndex: row.mailbox_index,
    emailAddress: row.email_address,
    stableIdempotencyKey: row.stable_idempotency_key,
    status: row.status,
    errorMessage: row.error_message,
    providerReference: row.provider_reference,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAuditRow(row: AuditRow): OrderAuditLogRecord {
  let parsedMeta: Record<string, unknown> | null = null;
  if (row.metadata_json) {
    try {
      parsedMeta = JSON.parse(row.metadata_json) as Record<string, unknown>;
    } catch {
      parsedMeta = null;
    }
  }
  return {
    id: row.id,
    orderId: row.order_id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorEmail: row.actor_email,
    previousStatus: row.previous_status,
    newStatus: row.new_status,
    reason: row.reason,
    metadata: parsedMeta,
    createdAt: row.created_at,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23505';
}

export class OrderRepository {
  constructor(private readonly db: Pool) {}

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRow>(
      'SELECT * FROM users WHERE lower(email) = lower($1)',
      [email.trim()],
    );
    const row = result.rows[0];
    return row ? mapUserRow(row) : null;
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRow>('SELECT * FROM users WHERE id = $1', [
      userId,
    ]);
    const row = result.rows[0];
    return row ? mapUserRow(row) : null;
  }

  private async resolveExistingOrder(
    existingId: string,
    existingHash: string,
    requestHash: string,
  ): Promise<CreateOrderRepoResult> {
    if (existingHash !== requestHash) {
      throw new ConflictError(
        'Idempotency key has already been used with a different order payload.',
      );
    }
    const detail = await this.findOrderById(existingId);
    if (!detail) {
      throw new NotFoundError('Existing idempotent order could not be loaded.');
    }
    return { order: detail, created: false };
  }

  async createOrderIdempotent(
    input: CreateOrderRepoInput,
  ): Promise<CreateOrderRepoResult> {
    const existingBefore = await this.db.query<{ id: string; request_hash: string }>(
      'SELECT id, request_hash FROM orders WHERE customer_id = $1 AND idempotency_key = $2',
      [input.customerId, input.idempotencyKey],
    );
    const existingRow = existingBefore.rows[0];
    if (existingRow) {
      return this.resolveExistingOrder(
        existingRow.id,
        existingRow.request_hash,
        input.requestHash,
      );
    }

    const orderId = `ord_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    try {
      await withTransaction(this.db, async (client) => {
        await client.query(
          `INSERT INTO orders (
            id, customer_id, domain, provider, mailbox_count, status,
            idempotency_key, request_hash, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            orderId,
            input.customerId,
            input.domain,
            input.provider,
            input.mailboxCount,
            OrderStatus.PENDING,
            input.idempotencyKey,
            input.requestHash,
            now,
            now,
          ],
        );

        for (let i = 1; i <= input.mailboxCount; i += 1) {
          await client.query(
            `INSERT INTO mailboxes (
              id, order_id, mailbox_index, email_address, stable_idempotency_key,
              status, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              `mb_${crypto.randomUUID()}`,
              orderId,
              i,
              buildMailboxEmailAddress(input.domain, i),
              `${orderId}:mb:${i}`,
              MailboxStatus.PENDING,
              now,
              now,
            ],
          );
        }

        await client.query(
          `INSERT INTO order_audit_logs (
            id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
          ) VALUES ($1, $2, $3, NULL, $4, $5, $6, $7)`,
          [
            `aud_${crypto.randomUUID()}`,
            orderId,
            input.customerId,
            OrderStatus.PENDING,
            'Order created by customer',
            JSON.stringify({
              domain: input.domain,
              provider: input.provider,
              mailboxCount: input.mailboxCount,
            }),
            now,
          ],
        );
      });
    } catch (err: unknown) {
      if (isUniqueViolation(err)) {
        const winning = await this.db.query<{ id: string; request_hash: string }>(
          'SELECT id, request_hash FROM orders WHERE customer_id = $1 AND idempotency_key = $2',
          [input.customerId, input.idempotencyKey],
        );
        const winner = winning.rows[0];
        if (winner) {
          return this.resolveExistingOrder(
            winner.id,
            winner.request_hash,
            input.requestHash,
          );
        }
      }
      throw err;
    }

    const createdDetail = await this.findOrderById(orderId);
    if (!createdDetail) {
      throw new Error('Failed to load newly created order.');
    }
    return { order: createdDetail, created: true };
  }

  async findOrderById(orderId: string): Promise<OrderDetail | null> {
    const orderResult = await this.db.query<OrderRow>(
      `SELECT o.*, u.name as customer_name, u.email as customer_email
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       WHERE o.id = $1`,
      [orderId],
    );
    const orderRow = orderResult.rows[0];
    if (!orderRow) {
      return null;
    }

    const mailboxResult = await this.db.query<MailboxRow>(
      'SELECT * FROM mailboxes WHERE order_id = $1 ORDER BY mailbox_index ASC',
      [orderId],
    );

    const auditResult = await this.db.query<AuditRow>(
      `SELECT a.*, u.name as actor_name, u.email as actor_email
       FROM order_audit_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.order_id = $1
       ORDER BY a.seq ASC`,
      [orderId],
    );

    return {
      ...mapOrderRow(orderRow),
      mailboxes: mailboxResult.rows.map(mapMailboxRow),
      auditLogs: auditResult.rows.map(mapAuditRow),
    };
  }

  async listOrders(filter: ListOrdersFilter): Promise<PaginatedOrdersResult> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.customerId) {
      params.push(filter.customerId);
      conditions.push(`o.customer_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      conditions.push(`o.status = $${params.length}`);
    }
    if (filter.provider) {
      params.push(filter.provider);
      conditions.push(`o.provider = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await this.db.query<{ total: number }>(
      `SELECT COUNT(*)::int as total FROM orders o ${whereClause}`,
      params,
    );

    const offset = (filter.page - 1) * filter.pageSize;
    const rowsResult = await this.db.query<OrderRow>(
      `SELECT o.*, u.name as customer_name, u.email as customer_email
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       ${whereClause}
       ORDER BY o.created_at DESC, o.seq DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filter.pageSize, offset],
    );

    const summaryParams: unknown[] = [];
    const summaryWhere = filter.customerId
      ? (summaryParams.push(filter.customerId), 'WHERE customer_id = $1')
      : '';
    const summaryResult = await this.db.query<{ status: OrderStatus; count: number }>(
      `SELECT status, COUNT(*)::int as count
       FROM orders
       ${summaryWhere}
       GROUP BY status`,
      summaryParams,
    );

    const counts: OrderSummaryCounts = {
      total: 0,
      pending: 0,
      provisioning: 0,
      active: 0,
      failed: 0,
    };

    for (const row of summaryResult.rows) {
      counts.total += row.count;
      if (row.status === OrderStatus.PENDING) counts.pending = row.count;
      if (row.status === OrderStatus.PROVISIONING) counts.provisioning = row.count;
      if (row.status === OrderStatus.ACTIVE) counts.active = row.count;
      if (row.status === OrderStatus.FAILED) counts.failed = row.count;
    }

    const total = countResult.rows[0]?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

    return {
      orders: rowsResult.rows.map(mapOrderRow),
      total,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages,
      counts,
    };
  }

  async retryFailedOrder(orderId: string, adminActorId: string): Promise<OrderDetail> {
    await withTransaction(this.db, async (client) => {
      const existing = await client.query<{ id: string; status: OrderStatus }>(
        'SELECT id, status FROM orders WHERE id = $1 FOR UPDATE',
        [orderId],
      );
      const current = existing.rows[0];
      if (!current) {
        throw new NotFoundError('Order not found.');
      }

      assertOrderTransition(current.status, OrderStatus.PENDING, Role.ADMIN);

      const now = new Date().toISOString();
      const updateResult = await client.query(
        `UPDATE orders
         SET status = $1, lease_token = NULL, worker_id = NULL, lease_expires_at = NULL,
             completed_at = NULL, updated_at = $2
         WHERE id = $3 AND status = $4`,
        [OrderStatus.PENDING, now, orderId, OrderStatus.FAILED],
      );

      if (updateResult.rowCount !== 1) {
        throw new ConflictError('Order state changed concurrently; retry aborted.');
      }

      // Preserve already ACTIVE mailboxes; only reset non-ACTIVE ones to PENDING.
      await client.query(
        `UPDATE mailboxes
         SET status = $1, error_message = NULL, updated_at = $2
         WHERE order_id = $3 AND status <> $4`,
        [MailboxStatus.PENDING, now, orderId, MailboxStatus.ACTIVE],
      );

      await client.query(
        `INSERT INTO order_audit_logs (
          id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          `aud_${crypto.randomUUID()}`,
          orderId,
          adminActorId,
          OrderStatus.FAILED,
          OrderStatus.PENDING,
          'Order queued for retry by administrator',
          JSON.stringify({ preservedActiveMailboxes: true }),
          now,
        ],
      );
    });

    const updated = await this.findOrderById(orderId);
    if (!updated) {
      throw new NotFoundError('Order not found after retry.');
    }
    return updated;
  }

  async recoverExpiredLeases(nowIso = new Date().toISOString()): Promise<number> {
    return withTransaction(this.db, async (client) => {
      const expiredRows = await client.query<{
        id: string;
        worker_id: string | null;
        lease_expires_at: string;
      }>(
        `SELECT id, worker_id, lease_expires_at
         FROM orders
         WHERE status = $1 AND lease_expires_at IS NOT NULL AND lease_expires_at < $2
         FOR UPDATE SKIP LOCKED`,
        [OrderStatus.PROVISIONING, nowIso],
      );

      let recovered = 0;
      for (const row of expiredRows.rows) {
        assertOrderTransition(OrderStatus.PROVISIONING, OrderStatus.FAILED, 'SYSTEM');
        const res = await client.query(
          `UPDATE orders
           SET status = $1, lease_token = NULL, worker_id = NULL, lease_expires_at = NULL, updated_at = $2
           WHERE id = $3 AND status = $4`,
          [OrderStatus.FAILED, nowIso, row.id, OrderStatus.PROVISIONING],
        );
        if (res.rowCount !== 1) {
          continue;
        }

        await client.query(
          `UPDATE mailboxes
           SET status = $1,
               error_message = COALESCE(error_message, 'Provisioning interrupted by expired worker lease'),
               updated_at = $2
           WHERE order_id = $3 AND status IN ($4, $5)`,
          [
            MailboxStatus.FAILED,
            nowIso,
            row.id,
            MailboxStatus.PENDING,
            MailboxStatus.PROVISIONING,
          ],
        );

        await client.query(
          `INSERT INTO order_audit_logs (
            id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
          ) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
          [
            `aud_${crypto.randomUUID()}`,
            row.id,
            OrderStatus.PROVISIONING,
            OrderStatus.FAILED,
            'Recovered abandoned order after worker lease expiry',
            JSON.stringify({
              previousWorkerId: row.worker_id,
              expiredAt: row.lease_expires_at,
            }),
            nowIso,
          ],
        );
        recovered += 1;
      }
      return recovered;
    });
  }

  async claimNextPendingOrder(
    workerId: string,
    leaseDurationMs: number,
  ): Promise<{ order: OrderDetail; leaseToken: string } | null> {
    const leaseToken = `lease_${crypto.randomUUID()}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();

    const claimedId = await withTransaction(this.db, async (client) => {
      const candidate = await client.query<{ id: string; status: OrderStatus }>(
        `SELECT id, status FROM orders
         WHERE status = $1
         ORDER BY created_at ASC, seq ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED`,
        [OrderStatus.PENDING],
      );
      const row = candidate.rows[0];
      if (!row) {
        return null;
      }

      assertOrderTransition(row.status, OrderStatus.PROVISIONING, 'SYSTEM');

      const res = await client.query(
        `UPDATE orders
         SET status = $1, lease_token = $2, worker_id = $3, lease_expires_at = $4, updated_at = $5
         WHERE id = $6 AND status = $7`,
        [
          OrderStatus.PROVISIONING,
          leaseToken,
          workerId,
          leaseExpiresAt,
          nowIso,
          row.id,
          OrderStatus.PENDING,
        ],
      );

      if (res.rowCount !== 1) {
        return null;
      }

      await client.query(
        `INSERT INTO order_audit_logs (
          id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
        ) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
        [
          `aud_${crypto.randomUUID()}`,
          row.id,
          OrderStatus.PENDING,
          OrderStatus.PROVISIONING,
          'Claimed by background provisioning worker',
          JSON.stringify({ workerId, leaseExpiresAt }),
          nowIso,
        ],
      );

      return row.id;
    });

    if (!claimedId) {
      return null;
    }

    const detail = await this.findOrderById(claimedId);
    if (!detail) {
      return null;
    }

    return { order: detail, leaseToken };
  }

  async claimOrderById(
    orderId: string,
    workerId: string,
    leaseDurationMs: number,
  ): Promise<{ order: OrderDetail; leaseToken: string } | null> {
    const leaseToken = `lease_${crypto.randomUUID()}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();

    const claimedId = await withTransaction(this.db, async (client) => {
      const candidate = await client.query<{ id: string; status: OrderStatus }>(
        `SELECT id, status FROM orders
         WHERE id = $1 AND status = $2
         FOR UPDATE SKIP LOCKED`,
        [orderId, OrderStatus.PENDING],
      );
      const row = candidate.rows[0];
      if (!row) {
        return null;
      }

      assertOrderTransition(row.status, OrderStatus.PROVISIONING, 'SYSTEM');

      const res = await client.query(
        `UPDATE orders
         SET status = $1, lease_token = $2, worker_id = $3, lease_expires_at = $4, updated_at = $5
         WHERE id = $6 AND status = $7`,
        [
          OrderStatus.PROVISIONING,
          leaseToken,
          workerId,
          leaseExpiresAt,
          nowIso,
          row.id,
          OrderStatus.PENDING,
        ],
      );

      if (res.rowCount !== 1) {
        return null;
      }

      await client.query(
        `INSERT INTO order_audit_logs (
          id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
        ) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
        [
          `aud_${crypto.randomUUID()}`,
          row.id,
          OrderStatus.PENDING,
          OrderStatus.PROVISIONING,
          'Claimed by on-demand provisioning worker',
          JSON.stringify({ workerId, leaseExpiresAt }),
          nowIso,
        ],
      );

      return row.id;
    });

    if (!claimedId) {
      return null;
    }

    const detail = await this.findOrderById(claimedId);
    if (!detail) {
      return null;
    }

    return { order: detail, leaseToken };
  }

  async continueOwnedOrder(
    orderId: string,
    workerId: string,
    leaseDurationMs: number,
  ): Promise<{ order: OrderDetail; leaseToken: string } | null> {
    const now = new Date();
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();

    const leaseToken = await withTransaction(this.db, async (client) => {
      const candidate = await client.query<{ lease_token: string }>(
        `SELECT lease_token FROM orders
         WHERE id = $1 AND status = $2 AND worker_id = $3
           AND lease_expires_at IS NOT NULL AND lease_expires_at > $4
         FOR UPDATE SKIP LOCKED`,
        [orderId, OrderStatus.PROVISIONING, workerId, nowIso],
      );
      const row = candidate.rows[0];
      if (!row) {
        return null;
      }

      const res = await client.query(
        `UPDATE orders
         SET lease_expires_at = $1, updated_at = $2
         WHERE id = $3 AND status = $4 AND worker_id = $5 AND lease_token = $6`,
        [leaseExpiresAt, nowIso, orderId, OrderStatus.PROVISIONING, workerId, row.lease_token],
      );

      return res.rowCount === 1 ? row.lease_token : null;
    });

    if (!leaseToken) {
      return null;
    }

    const detail = await this.findOrderById(orderId);
    if (!detail) {
      return null;
    }

    return { order: detail, leaseToken };
  }

  async withOrderStepLock<T>(
    orderId: string,
    fn: () => Promise<T>,
  ): Promise<{ acquired: boolean; value: T | null }> {
    // Session-level advisory locks must run on a direct connection. The pooled
    // Neon endpoint (PgBouncer transaction mode) can switch backends between
    // transactions, which would leave locks on an unrelated connection.
    const client = new Client({
      connectionString: resolveConnectionString(true),
      ssl: buildSslConfig(),
      connectionTimeoutMillis: 10_000,
    });
    await client.connect();
    try {
      const lock = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
        [orderId],
      );
      if (!lock.rows[0]?.locked) {
        return { acquired: false, value: null };
      }

      try {
        const value = await fn();
        return { acquired: true, value };
      } finally {
        await client
          .query('SELECT pg_advisory_unlock(hashtext($1))', [orderId])
          .catch(() => undefined);
      }
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async renewLeaseIfOwned(
    orderId: string,
    workerId: string,
    leaseToken: string,
    leaseDurationMs: number,
  ): Promise<boolean> {
    const now = new Date();
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();

    const res = await this.db.query(
      `UPDATE orders
       SET lease_expires_at = $1, updated_at = $2
       WHERE id = $3 AND status = $4 AND worker_id = $5 AND lease_token = $6`,
      [leaseExpiresAt, nowIso, orderId, OrderStatus.PROVISIONING, workerId, leaseToken],
    );

    return res.rowCount === 1;
  }

  async markMailboxProvisioningIfLeaseOwned(
    orderId: string,
    leaseToken: string,
    mailboxId: string,
  ): Promise<boolean> {
    return withTransaction(this.db, async (client) => {
      const owned = await client.query(
        'SELECT id FROM orders WHERE id = $1 AND status = $2 AND lease_token = $3 FOR UPDATE',
        [orderId, OrderStatus.PROVISIONING, leaseToken],
      );
      if (owned.rowCount !== 1) {
        return false;
      }

      const now = new Date().toISOString();
      await client.query(
        `UPDATE mailboxes
         SET status = $1, error_message = NULL, updated_at = $2
         WHERE id = $3 AND order_id = $4 AND status <> $5`,
        [MailboxStatus.PROVISIONING, now, mailboxId, orderId, MailboxStatus.ACTIVE],
      );
      return true;
    });
  }

  async updateMailboxResultIfLeaseOwned(
    orderId: string,
    leaseToken: string,
    mailboxId: string,
    payload: MailboxUpdatePayload,
  ): Promise<boolean> {
    return withTransaction(this.db, async (client) => {
      const owned = await client.query(
        'SELECT id FROM orders WHERE id = $1 AND status = $2 AND lease_token = $3 FOR UPDATE',
        [orderId, OrderStatus.PROVISIONING, leaseToken],
      );
      if (owned.rowCount !== 1) {
        return false;
      }

      const now = new Date().toISOString();
      await client.query(
        `UPDATE mailboxes
         SET status = $1, provider_reference = $2, error_message = $3, updated_at = $4
         WHERE id = $5 AND order_id = $6 AND status <> $7`,
        [
          payload.status,
          payload.providerReference,
          payload.errorMessage,
          now,
          mailboxId,
          orderId,
          MailboxStatus.ACTIVE,
        ],
      );
      return true;
    });
  }

  async completeOrderIfLeaseOwned(
    orderId: string,
    leaseToken: string,
    targetStatus: OrderStatus.ACTIVE | OrderStatus.FAILED,
    reason: string,
    metadata?: Record<string, unknown>,
  ): Promise<boolean> {
    return withTransaction(this.db, async (client) => {
      const current = await client.query<{ id: string; status: OrderStatus }>(
        'SELECT id, status FROM orders WHERE id = $1 AND status = $2 AND lease_token = $3 FOR UPDATE',
        [orderId, OrderStatus.PROVISIONING, leaseToken],
      );
      const row = current.rows[0];
      if (!row) {
        return false;
      }

      assertOrderTransition(row.status, targetStatus, 'SYSTEM');

      const now = new Date().toISOString();
      const completedAt = targetStatus === OrderStatus.ACTIVE ? now : null;

      const res = await client.query(
        `UPDATE orders
         SET status = $1, lease_token = NULL, worker_id = NULL, lease_expires_at = NULL,
             completed_at = $2, updated_at = $3
         WHERE id = $4 AND status = $5 AND lease_token = $6`,
        [targetStatus, completedAt, now, orderId, OrderStatus.PROVISIONING, leaseToken],
      );

      if (res.rowCount !== 1) {
        return false;
      }

      await client.query(
        `INSERT INTO order_audit_logs (
          id, order_id, actor_id, previous_status, new_status, reason, metadata_json, created_at
        ) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
        [
          `aud_${crypto.randomUUID()}`,
          orderId,
          OrderStatus.PROVISIONING,
          targetStatus,
          reason,
          metadata ? JSON.stringify(metadata) : null,
          now,
        ],
      );

      return true;
    });
  }
}
