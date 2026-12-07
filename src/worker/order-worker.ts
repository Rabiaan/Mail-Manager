import crypto from 'node:crypto';
import {
  MailboxStatus,
  OrderStatus,
} from '../features/orders/domain/order.types';
import {
  createDefaultProviderRegistry,
  ProviderRegistry,
} from '../features/orders/infrastructure/providers/provider.factory';
import { OrderRepository } from '../features/orders/infrastructure/repositories/order.repository';
import { OrderProcessor } from './order-processor';

export interface OrderWorkerConfig {
  workerId?: string;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  providerRegistry?: ProviderRegistry;
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export class OrderWorker {
  public readonly workerId: string;
  private readonly pollIntervalMs: number;
  private readonly leaseDurationMs: number;
  private readonly processor: OrderProcessor;
  private readonly log: (message: string, meta?: Record<string, unknown>) => void;

  private running = false;
  private stopping = false;
  private sleepTimer: NodeJS.Timeout | null = null;
  private sleepResolve: (() => void) | null = null;

  constructor(
    private readonly repository: OrderRepository,
    config: OrderWorkerConfig = {},
  ) {
    this.workerId = config.workerId ?? `worker-${process.pid}-${crypto.randomUUID().slice(0, 6)}`;
    this.pollIntervalMs = config.pollIntervalMs ?? 1000;
    this.leaseDurationMs = config.leaseDurationMs ?? 30_000;
    const registry = config.providerRegistry ?? createDefaultProviderRegistry();
    this.processor = new OrderProcessor(repository, registry);
    this.log =
      config.logger ??
      ((msg, meta) => {
        const suffix = meta ? ` ${JSON.stringify(meta)}` : '';
        console.log(`[worker:${this.workerId}] ${msg}${suffix}`);
      });
  }

  async runSingleCycle(): Promise<{ claimedOrderId: string | null; recoveredCount: number }> {
    const recoveredCount = await this.repository.recoverExpiredLeases();
    if (recoveredCount > 0) {
      this.log('Recovered expired order leases', { recoveredCount });
    }

    const claimed = await this.repository.claimNextPendingOrder(
      this.workerId,
      this.leaseDurationMs,
    );

    if (!claimed) {
      return { claimedOrderId: null, recoveredCount };
    }

    this.log('Claimed order for provisioning', {
      orderId: claimed.order.id,
      provider: claimed.order.provider,
      mailboxCount: claimed.order.mailboxCount,
    });

    const outcome = await this.processor.process(claimed.order, {
      workerId: this.workerId,
      leaseToken: claimed.leaseToken,
      leaseDurationMs: this.leaseDurationMs,
      shouldStop: () => this.stopping,
    });

    this.log('Finished processing order', {
      orderId: claimed.order.id,
      finalStatus: outcome.finalStatus,
      abortedDueToLostLease: outcome.abortedDueToLostLease,
      activeCount: outcome.activeCount,
      failedCount: outcome.failedCount,
    });

    return { claimedOrderId: claimed.order.id, recoveredCount };
  }

  async runStep(
    orderId: string,
    options: { maxMailboxes?: number } = {},
  ): Promise<{
    orderId: string;
    state: 'processed' | 'not_ready' | 'busy';
    completed: boolean;
    finalStatus: OrderStatus.ACTIVE | OrderStatus.FAILED | null;
    hasMore: boolean;
    abortedDueToLostLease: boolean;
  }> {
    const lock = await this.repository.withOrderStepLock(orderId, async () => {
      const recoveredCount = await this.repository.recoverExpiredLeases();
      if (recoveredCount > 0) {
        this.log('Recovered expired order leases', { recoveredCount });
      }

      const claimed =
        (await this.repository.continueOwnedOrder(
          orderId,
          this.workerId,
          this.leaseDurationMs,
        )) ??
        (await this.repository.claimOrderById(
          orderId,
          this.workerId,
          this.leaseDurationMs,
        ));

      if (!claimed) {
        return {
          state: 'not_ready' as const,
          completed: false,
          finalStatus: null,
          hasMore: false,
          abortedDueToLostLease: false,
        };
      }

      this.log('Claimed order for on-demand provisioning step', {
        orderId: claimed.order.id,
        provider: claimed.order.provider,
        mailboxCount: claimed.order.mailboxCount,
      });

      const outcome = await this.processor.process(claimed.order, {
        workerId: this.workerId,
        leaseToken: claimed.leaseToken,
        leaseDurationMs: this.leaseDurationMs,
        maxMailboxes: options.maxMailboxes ?? 1,
        shouldStop: () => this.stopping,
      });

      const latest = await this.repository.findOrderById(orderId);
      const hasMore =
        latest?.mailboxes.some((m) => m.status === MailboxStatus.PENDING) ?? false;

      this.log('Finished on-demand provisioning step', {
        orderId,
        completed: outcome.completed,
        finalStatus: outcome.finalStatus,
        hasMore,
        abortedDueToLostLease: outcome.abortedDueToLostLease,
      });

      return {
        state: 'processed' as const,
        completed: outcome.completed,
        finalStatus: outcome.finalStatus,
        hasMore,
        abortedDueToLostLease: outcome.abortedDueToLostLease,
      };
    });

    if (!lock.acquired) {
      return {
        orderId,
        state: 'busy',
        completed: false,
        finalStatus: null,
        hasMore: false,
        abortedDueToLostLease: false,
      };
    }

    return { orderId, ...lock.value! };
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stopping = false;
    this.log('Started background order worker', {
      pollIntervalMs: this.pollIntervalMs,
      leaseDurationMs: this.leaseDurationMs,
    });

    while (!this.stopping) {
      try {
        const { claimedOrderId } = await this.runSingleCycle();
        if (this.stopping) break;
        if (!claimedOrderId) {
          await this.interruptibleSleep(this.pollIntervalMs);
        }
      } catch (err) {
        this.log('Worker cycle encountered an error', {
          error: err instanceof Error ? err.message : String(err),
        });
        await this.interruptibleSleep(Math.min(this.pollIntervalMs * 2, 5000));
      }
    }

    this.running = false;
    this.log('Stopped background order worker');
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
    if (this.sleepResolve) {
      this.sleepResolve();
      this.sleepResolve = null;
    }
  }

  private interruptibleSleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.sleepResolve = resolve;
      this.sleepTimer = setTimeout(() => {
        this.sleepTimer = null;
        this.sleepResolve = null;
        resolve();
      }, ms);
    });
  }
}
