import crypto from 'node:crypto';
import { Provider } from '../../domain/order.types';
import {
  MailboxProvider,
  MailboxProviderOptions,
  ProvisionMailboxRequest,
  ProvisionMailboxResult,
} from './provider.interface';

const GOOGLE_ERROR_MESSAGES = [
  'Google Workspace Directory API quota exceeded (429)',
  'Workspace domain DKIM verification pending timeout',
  'Upstream Google Admin SDK transient error (503)',
];

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GoogleMailboxProvider implements MailboxProvider {
  public readonly provider = Provider.GOOGLE;
  private readonly failureRate: number;
  private readonly randomFn: () => number;
  private readonly delayMs: number | (() => number);

  constructor(options: MailboxProviderOptions = {}) {
    this.failureRate = options.failureRate ?? 0.2;
    this.randomFn = options.randomFn ?? Math.random;
    this.delayMs = options.delayMs ?? (() => 1200 + Math.floor(this.randomFn() * 1300));
  }

  async provisionMailbox(request: ProvisionMailboxRequest): Promise<ProvisionMailboxResult> {
    const waitMs = typeof this.delayMs === 'function' ? this.delayMs() : this.delayMs;
    await sleep(waitMs);

    const roll = this.randomFn();
    if (roll < this.failureRate) {
      const idx = Math.floor(this.randomFn() * GOOGLE_ERROR_MESSAGES.length) % GOOGLE_ERROR_MESSAGES.length;
      return {
        success: false,
        errorCode: 'GOOGLE_PROVISION_FAILED',
        errorMessage: GOOGLE_ERROR_MESSAGES[idx] ?? 'Google Workspace provisioning error',
      };
    }

    const digest = crypto
      .createHash('sha256')
      .update(request.stableIdempotencyKey)
      .digest('hex')
      .slice(0, 10);

    return {
      success: true,
      providerReference: `gws-${digest}`,
    };
  }
}
