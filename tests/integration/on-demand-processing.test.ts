import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../../src/server/app';
import { DEV_SEED_USERS } from '../../src/features/orders/infrastructure/db/database';
import { OrderRepository } from '../../src/features/orders/infrastructure/repositories/order.repository';
import { Provider } from '../../src/features/orders/domain/order.types';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database';

describe('On-demand order processing endpoint', () => {
  let testDb: TestDatabase;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    testDb = await createTestDatabase();
    const app = createApiApp(new OrderRepository(testDb.pool));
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
    return ((await res.json()) as { token: string }).token;
  }

  it('advances one mailbox per call and enforces authentication and ownership', async () => {
    const owner = DEV_SEED_USERS[1]!;
    const other = DEV_SEED_USERS[2]!;
    const ownerToken = await login(owner.email, owner.password);
    const otherToken = await login(other.email, other.password);

    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'Idempotency-Key': 'process-step-key-1',
      },
      body: JSON.stringify({
        domain: 'on-demand.example.com',
        provider: Provider.GOOGLE,
        mailboxCount: 3,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      order: { id: string; status: string; mailboxes: Array<{ status: string }> };
    };
    expect(created.order.status).toBe('PENDING');

    const unauthenticated = await fetch(
      `${baseUrl}/api/orders/${created.order.id}/process`,
      { method: 'POST' },
    );
    expect(unauthenticated.status).toBe(401);

    const crossTenant = await fetch(
      `${baseUrl}/api/orders/${created.order.id}/process`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${otherToken}` },
      },
    );
    expect(crossTenant.status).toBe(403);

    const firstStep = await fetch(
      `${baseUrl}/api/orders/${created.order.id}/process`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(firstStep.status).toBe(200);
    const firstBody = (await firstStep.json()) as {
      order: { status: string; mailboxes: Array<{ status: string }> };
      processing: { state: string; hasMore: boolean };
    };
    expect(firstBody.processing.state).toBe('processed');
    expect(firstBody.order.status).toBe('PROVISIONING');
    expect(
      firstBody.order.mailboxes.filter((m) => m.status !== 'PENDING'),
    ).toHaveLength(1);
    expect(firstBody.processing.hasMore).toBe(true);

    let finalStatus = '';
    for (let i = 0; i < 10; i += 1) {
      const res = await fetch(
        `${baseUrl}/api/orders/${created.order.id}/process`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}` },
        },
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        order: { status: string };
        processing: { state: string };
      };
      finalStatus = body.order.status;
      if (finalStatus === 'ACTIVE' || finalStatus === 'FAILED') break;
    }

    expect(['ACTIVE', 'FAILED']).toContain(finalStatus);
  }, 120_000);
});
