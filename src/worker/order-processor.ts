import {
  MailboxStatus,
  OrderDetail,
  OrderStatus,
} from '../features/orders/domain/order.types';
import { ProviderRegistry } from '../features/orders/infrastructure/providers/provider.factory';
import { OrderRepository } from '../features/orders/infrastructure/repositories/order.repository';

export interface ProcessOrderOptions {
  workerId: string;
  leaseToken: string;
  leaseDurationMs: number;
  maxMailboxes?: number;
  shouldStop?: () => boolean;
}

export interface ProcessOrderOutcome {
  completed: boolean;
  finalStatus: OrderStatus.ACTIVE | OrderStatus.FAILED | null;
  abortedDueToLostLease: boolean;
  activeCount: number;
  failedCount: number;
}

export class OrderProcessor {
  constructor(
    private readonly repository: OrderRepository,
    private readonly providerRegistry: ProviderRegistry,
  ) {}

  async process(
    order: OrderDetail,
    options: ProcessOrderOptions,
  ): Promise<ProcessOrderOutcome> {
    const provider = this.providerRegistry.get(order.provider);

    let activeCount = 0;
    let failedCount = 0;
    let processedThisCall = 0;

    for (const mailbox of order.mailboxes) {
      if (options.shouldStop?.()) {
        return {
          completed: false,
          finalStatus: null,
          abortedDueToLostLease: false,
          activeCount,
          failedCount,
        };
      }

      if (
        options.maxMailboxes !== undefined &&
        processedThisCall >= options.maxMailboxes
      ) {
        break;
      }

      // Preserve already ACTIVE mailboxes (e.g., on admin retry after partial failure).
      if (mailbox.status === MailboxStatus.ACTIVE) {
        activeCount += 1;
        continue;
      }

      // Another on-demand step may already be provisioning this mailbox.
      if (mailbox.status === MailboxStatus.PROVISIONING) {
        continue;
      }

      const leaseRenewed = await this.repository.renewLeaseIfOwned(
        order.id,
        options.workerId,
        options.leaseToken,
        options.leaseDurationMs,
      );
      if (!leaseRenewed) {
        return {
          completed: false,
          finalStatus: null,
          abortedDueToLostLease: true,
          activeCount,
          failedCount,
        };
      }

      const marked = await this.repository.markMailboxProvisioningIfLeaseOwned(
        order.id,
        options.leaseToken,
        mailbox.id,
      );
      if (!marked) {
        return {
          completed: false,
          finalStatus: null,
          abortedDueToLostLease: true,
          activeCount,
          failedCount,
        };
      }

      // Execute slow provider call strictly outside any database transaction.
      let result;
      try {
        result = await provider.provisionMailbox({
          orderId: order.id,
          mailboxId: mailbox.id,
          emailAddress: mailbox.emailAddress,
          domain: order.domain,
          stableIdempotencyKey: mailbox.stableIdempotencyKey,
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Unexpected provider failure';
        result = {
          success: false as const,
          errorCode: 'PROVIDER_EXCEPTION',
          errorMessage: message,
        };
      }

      const updated = await this.repository.updateMailboxResultIfLeaseOwned(
        order.id,
        options.leaseToken,
        mailbox.id,
        result.success
          ? {
              status: MailboxStatus.ACTIVE,
              providerReference: result.providerReference,
              errorMessage: null,
            }
          : {
              status: MailboxStatus.FAILED,
              providerReference: null,
              errorMessage: result.errorMessage,
            },
      );

      if (!updated) {
        return {
          completed: false,
          finalStatus: null,
          abortedDueToLostLease: true,
          activeCount,
          failedCount,
        };
      }

      if (result.success) {
        activeCount += 1;
      } else {
        failedCount += 1;
      }
      processedThisCall += 1;
    }

    const latest = await this.repository.findOrderById(order.id);
    if (!latest) {
      return {
        completed: false,
        finalStatus: null,
        abortedDueToLostLease: true,
        activeCount,
        failedCount,
      };
    }

    const actualActive = latest.mailboxes.filter(
      (m) => m.status === MailboxStatus.ACTIVE,
    ).length;
    const actualFailed = latest.mailboxes.filter(
      (m) => m.status === MailboxStatus.FAILED,
    ).length;
    const hasUnfinished = latest.mailboxes.some(
      (m) =>
        m.status === MailboxStatus.PENDING ||
        m.status === MailboxStatus.PROVISIONING,
    );

    if (hasUnfinished) {
      return {
        completed: false,
        finalStatus: null,
        abortedDueToLostLease: false,
        activeCount: actualActive,
        failedCount: actualFailed,
      };
    }

    const allSucceeded = actualFailed === 0 && actualActive === latest.mailboxes.length;
    const targetStatus = allSucceeded ? OrderStatus.ACTIVE : OrderStatus.FAILED;
    const reason = allSucceeded
      ? `All ${actualActive} mailboxes provisioned successfully`
      : `Provisioning completed with ${actualFailed} failed mailbox(es) (${actualActive} active preserved)`;

    const completed = await this.repository.completeOrderIfLeaseOwned(
      order.id,
      options.leaseToken,
      targetStatus,
      reason,
      {
        workerId: options.workerId,
        activeCount: actualActive,
        failedCount: actualFailed,
      },
    );

    return {
      completed,
      finalStatus: completed ? targetStatus : null,
      abortedDueToLostLease: !completed,
      activeCount: actualActive,
      failedCount: actualFailed,
    };
  }
}
