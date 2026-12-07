import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../../src/server/app';
import { DEV_SEED_USERS } from '../../src/features/orders/infrastructure/db/database';
import { OrderRepository } from '../../src/features/orders/infrastructure/repositories/order.repository';
import { OrderStatus, Provider } from '../../src/features/orders/domain/order.types';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database';

describe('Order creation, idempotency, and authorization integration', () => {
  let testDb: TestDatabase;
  let repository: OrderRepository;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    testDb = await createTestDatabase();
    repository = new OrderRepository(testDb.pool);

    const app = createApiApp(repository);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await testDb.cleanup();
  });

  async function login(email: string, password: string): Promise<string> {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    return body.token;
  }

  it('creates order, exact mailbox rows, and initial audit log atomically, and enforces idempotency', async () => {
    const cust1 = DEV_SEED_USERS[1];
    const cust2 = DEV_SEED_USERS[2];
    const token1 = await login(cust1.email, cust1.password);
    const token2 = await login(cust2.email, cust2.password);

    const key = 'idem-key-0001';
    const payload = {
      domain: 'acme-outbound.com',
      provider: Provider.GOOGLE,
      mailboxCount: 4,
    };

    // 1. Initial creation
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token1}`,
        'Idempotency-Key': key,
      },
      body: JSON.stringify(payload),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      order: {
        id: string;
        status: string;
        mailboxes: Array<{ emailAddress: string; status: string }>;
        auditLogs: Array<{ newStatus: string; previousStatus: string | null }>;
      };
      idempotentReplay: boolean;
    };
    expect(createdBody.idempotentReplay).toBe(false);
    expect(createdBody.order.status).toBe(OrderStatus.PENDING);
    expect(createdBody.order.mailboxes).toHaveLength(4);
    expect(createdBody.order.auditLogs).toHaveLength(1);
    expect(createdBody.order.auditLogs[0]?.newStatus).toBe(OrderStatus.PENDING);

    // 2. Replay with same customer + same key + same payload returns original order
    const replayRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token1}`,
        'Idempotency-Key': key,
      },
      body: JSON.stringify(payload),
    });
    expect(replayRes.status).toBe(200);
    const replayBody = (await replayRes.json()) as typeof createdBody;
    expect(replayBody.idempotentReplay).toBe(true);
    expect(replayBody.order.id).toBe(createdBody.order.id);

    // 3. Same customer + same key + different payload returns 409 CONFLICT
    const conflictRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token1}`,
        'Idempotency-Key': key,
      },
      body: JSON.stringify({ ...payload, mailboxCount: 5 }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: { code: string } };
    expect(conflictBody.error.code).toBe('CONFLICT');

    // 4. Different customer can reuse the exact same Idempotency-Key
    const otherCustRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token2}`,
        'Idempotency-Key': key,
      },
      body: JSON.stringify(payload),
    });
    expect(otherCustRes.status).toBe(201);
    const otherCustBody = (await otherCustRes.json()) as typeof createdBody;
    expect(otherCustBody.order.id).not.toBe(createdBody.order.id);

    // 5. Cross-customer ownership check (IDOR denial)
    const idorRes = await fetch(`${baseUrl}/api/orders/${createdBody.order.id}`, {
      headers: { Authorization: `Bearer ${token2}` },
    });
    expect(idorRes.status).toBe(403);

    // 6. Customer cannot call admin retry endpoint
    const custRetryRes = await fetch(
      `${baseUrl}/api/orders/${createdBody.order.id}/retry`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token1}` },
      },
    );
    expect(custRetryRes.status).toBe(403);
  });

  it('prevents duplicate orders under concurrent identical requests', async () => {
    const cust1 = DEV_SEED_USERS[1];
    const token1 = await login(cust1.email, cust1.password);
    const key = 'concurrent-key-999';
    const payload = {
      domain: 'concurrent-mail.io',
      provider: Provider.MICROSOFT,
      mailboxCount: 3,
    };

    const responses = await Promise.all(
      Array.from({ length: 6 }).map(() =>
        fetch(`${baseUrl}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token1}`,
            'Idempotency-Key': key,
          },
          body: JSON.stringify(payload),
        }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    expect(statuses.every((s) => s === 200 || s === 201)).toBe(true);

    const bodies = (await Promise.all(responses.map((r) => r.json()))) as Array<{
      order: { id: string };
    }>;
    const uniqueIds = new Set(bodies.map((b) => b.order.id));
    expect(uniqueIds.size).toBe(1);

    const rowCount = await testDb.pool.query<{ count: number }>(
      'SELECT COUNT(*)::int as count FROM orders',
    );
    expect(rowCount.rows[0]?.count).toBe(1);
  });

  it('supports admin listing with status/provider filters and pagination', async () => {
    const cust1 = DEV_SEED_USERS[1];
    const admin = DEV_SEED_USERS[0];
    const custToken = await login(cust1.email, cust1.password);
    const adminToken = await login(admin.email, admin.password);

    await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
        'Idempotency-Key': 'filter-test-1',
      },
      body: JSON.stringify({ domain: 'g1.example.com', provider: Provider.GOOGLE, mailboxCount: 2 }),
    });
    await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
        'Idempotency-Key': 'filter-test-2',
      },
      body: JSON.stringify({ domain: 'm1.example.com', provider: Provider.MICROSOFT, mailboxCount: 2 }),
    });

    const filteredRes = await fetch(
      `${baseUrl}/api/orders?provider=MICROSOFT&status=PENDING&page=1&pageSize=1`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(filteredRes.status).toBe(200);
    const body = (await filteredRes.json()) as {
      orders: Array<{ domain: string; provider: string }>;
      total: number;
      pageSize: number;
    };
    expect(body.total).toBe(1);
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0]?.domain).toBe('m1.example.com');
  });
});
