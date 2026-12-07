import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CreateOrderService } from '../../src/features/orders/application/services/create-order.service';
import { RetryOrderService } from '../../src/features/orders/application/services/retry-order.service';
import { InvalidStateTransitionError } from '../../src/features/orders/domain/order.errors';
import {
  MailboxStatus,
  OrderStatus,
  Provider,
  Role,
} from '../../src/features/orders/domain/order.types';
import { DEV_SEED_USERS } from '../../src/features/orders/infrastructure/db/database';
import { GoogleMailboxProvider } from '../../src/features/orders/infrastructure/providers/google.provider';
import { MicrosoftMailboxProvider } from '../../src/features/orders/infrastructure/providers/microsoft.provider';
import { ProviderRegistry } from '../../src/features/orders/infrastructure/providers/provider.factory';
import { OrderRepository } from '../../src/features/orders/infrastructure/repositories/order.repository';
import { OrderWorker } from '../../src/worker/order-worker';
import { createTestDatabase, type TestDatabase } from '../helpers/test-database';

describe('Worker claiming, partial failure, lease recovery, and admin retry integration', () => {
  let testDb: TestDatabase;
  let repository: OrderRepository;
  let createOrderService: CreateOrderService;
  let retryOrderService: RetryOrderService;

  const customer = DEV_SEED_USERS[1];
  const admin = DEV_SEED_USERS[0];

  beforeEach(async () => {
    testDb = await createTestDatabase();
    repository = new OrderRepository(testDb.pool);
    createOrderService = new CreateOrderService(repository);
    retryOrderService = new RetryOrderService(repository);
  });

  afterEach(async () => {
    await testDb.cleanup();
  });

  it('preserves partial mailbox successes on failure and skips active mailboxes on admin retry', async () => {
    const { order } = await createOrderService.execute({
      customerId: customer.id,
      domain: 'partial-retry.com',
      provider: Provider.GOOGLE,
      mailboxCount: 3,
      idempotencyKey: 'partial-key-1',
    });

    // Deterministic sequence: mailbox 1 succeeds (0.9), mailbox 2 fails (0.05), mailbox 3 succeeds (0.9), then retry succeeds (0.9)
    const rolls = [0.9, 0.05, 0.0, 0.9, 0.9];
    let idx = 0;
    const registry = new ProviderRegistry();
    registry.register(
      new GoogleMailboxProvider({
        delayMs: 0,
        failureRate: 0.2,
        randomFn: () => rolls[idx++] ?? 0.9,
      }),
    );
    registry.register(new MicrosoftMailboxProvider({ delayMs: 0, failureRate: 0 }));

    const worker = new OrderWorker(repository, {
      workerId: 'worker-test-1',
      providerRegistry: registry,
      logger: () => {},
    });

    const cycle1 = await worker.runSingleCycle();
    expect(cycle1.claimedOrderId).toBe(order.id);

    const afterFail = (await repository.findOrderById(order.id))!;
    expect(afterFail.status).toBe(OrderStatus.FAILED);
    expect(afterFail.mailboxes[0]?.status).toBe(MailboxStatus.ACTIVE);
    expect(afterFail.mailboxes[0]?.providerReference).toMatch(/^gws-/);
    expect(afterFail.mailboxes[1]?.status).toBe(MailboxStatus.FAILED);
    expect(afterFail.mailboxes[1]?.errorMessage).toBeTruthy();
    expect(afterFail.mailboxes[2]?.status).toBe(MailboxStatus.ACTIVE);

    const firstRef = afterFail.mailboxes[0]?.providerReference;

    // Admin retries the failed order
    const retried = await retryOrderService.execute(order.id, {
      id: admin.id,
      role: Role.ADMIN,
    });
    expect(retried.status).toBe(OrderStatus.PENDING);
    expect(retried.mailboxes[0]?.status).toBe(MailboxStatus.ACTIVE);
    expect(retried.mailboxes[1]?.status).toBe(MailboxStatus.PENDING);
    expect(retried.mailboxes[2]?.status).toBe(MailboxStatus.ACTIVE);

    // Concurrent duplicate retry must be rejected
    await expect(
      retryOrderService.execute(order.id, { id: admin.id, role: Role.ADMIN }),
    ).rejects.toThrow(InvalidStateTransitionError);

    // Worker runs again; should only provision mailbox 2 and complete ACTIVE
    const cycle2 = await worker.runSingleCycle();
    expect(cycle2.claimedOrderId).toBe(order.id);

    const afterSuccess = (await repository.findOrderById(order.id))!;
    expect(afterSuccess.status).toBe(OrderStatus.ACTIVE);
    expect(afterSuccess.completedAt).toBeTruthy();
    expect(afterSuccess.mailboxes.every((m) => m.status === MailboxStatus.ACTIVE)).toBe(true);
    expect(afterSuccess.mailboxes[0]?.providerReference).toBe(firstRef);
  });

  it('prevents two workers from claiming the same pending order simultaneously', async () => {
    const { order } = await createOrderService.execute({
      customerId: customer.id,
      domain: 'multi-worker.com',
      provider: Provider.MICROSOFT,
      mailboxCount: 2,
      idempotencyKey: 'multi-worker-key',
    });

    const registry = new ProviderRegistry();
    registry.register(new GoogleMailboxProvider({ delayMs: 0, failureRate: 0 }));
    registry.register(new MicrosoftMailboxProvider({ delayMs: 20, failureRate: 0 }));

    const w1 = new OrderWorker(repository, {
      workerId: 'worker-A',
      providerRegistry: registry,
      logger: () => {},
    });
    const w2 = new OrderWorker(repository, {
      workerId: 'worker-B',
      providerRegistry: registry,
      logger: () => {},
    });

    const [r1, r2] = await Promise.all([w1.runSingleCycle(), w2.runSingleCycle()]);
    const claimedIds = [r1.claimedOrderId, r2.claimedOrderId].filter(Boolean);
    expect(claimedIds).toEqual([order.id]);

    const finalOrder = (await repository.findOrderById(order.id))!;
    expect(finalOrder.status).toBe(OrderStatus.ACTIVE);
    const provisioningAudits = finalOrder.auditLogs.filter(
      (a) => a.newStatus === OrderStatus.PROVISIONING,
    );
    expect(provisioningAudits).toHaveLength(1);
  });

  it('recovers expired leases and fences stale workers from overwriting reclaimed jobs', async () => {
    const { order } = await createOrderService.execute({
      customerId: customer.id,
      domain: 'stale-lease.com',
      provider: Provider.GOOGLE,
      mailboxCount: 1,
      idempotencyKey: 'stale-lease-key',
    });

    // Worker 1 claims order with an already-expired lease (-1000ms)
    const claimed = await repository.claimNextPendingOrder('worker-crashed', -1000);
    expect(claimed).not.toBeNull();

    // Recovery sweep identifies expired lease and moves PROVISIONING -> FAILED
    const recoveredCount = await repository.recoverExpiredLeases();
    expect(recoveredCount).toBe(1);

    // Stale worker wakes up and tries to write mailbox result or complete order with old leaseToken
    const mbId = claimed!.order.mailboxes[0]!.id;
    const staleUpdate = await repository.updateMailboxResultIfLeaseOwned(
      order.id,
      claimed!.leaseToken,
      mbId,
      {
        status: MailboxStatus.ACTIVE,
        providerReference: 'gws-stale',
        errorMessage: null,
      },
    );
    expect(staleUpdate).toBe(false);

    const staleComplete = await repository.completeOrderIfLeaseOwned(
      order.id,
      claimed!.leaseToken,
      OrderStatus.ACTIVE,
      'Stale completion attempt',
    );
    expect(staleComplete).toBe(false);

    const current = (await repository.findOrderById(order.id))!;
    expect(current.status).toBe(OrderStatus.FAILED);
    expect(current.mailboxes[0]?.status).toBe(MailboxStatus.FAILED);
  });
});
