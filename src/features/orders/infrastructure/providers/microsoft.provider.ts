import crypto from 'node:crypto';
import { Provider } from '../../domain/order.types';
import {
  MailboxProvider,
  MailboxProviderOptions,
  ProvisionMailboxRequest,
  ProvisionMailboxResult,
} from './provider.interface';

const MICROSOFT_ERROR_MESSAGES = [
  'Exchange Online tenant throttling limit reached (429)',
  'Microsoft Graph user license assignment timeout',
  'M365 domain MX verification propagation delay',
];

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MicrosoftMailboxProvider implements MailboxProvider {
  public readonly provider = Provider.MICROSOFT;
  private readonly failureRate: number;
  private readonly randomFn: () => number;
  private readonly delayMs: number | (() => number);

  constructor(options: MailboxProviderOptions = {}) {
    this.failureRate = options.failureRate ?? 0.2;
    this.randomFn = options.randomFn ?? Math.random;
    this.delayMs = options.delayMs ?? (() => 1300 + Math.floor(this.randomFn() * 1400));
  }

  async provisionMailbox(request: ProvisionMailboxRequest): Promise<ProvisionMailboxResult> {
    const waitMs = typeof this.delayMs === 'function' ? this.delayMs() : this.delayMs;
    await sleep(waitMs);

    const roll = this.randomFn();
    if (roll < this.failureRate) {
      const idx = Math.floor(this.randomFn() * MICROSOFT_ERROR_MESSAGES.length) % MICROSOFT_ERROR_MESSAGES.length;
      return {
        success: false,
        errorCode: 'MICROSOFT_PROVISION_FAILED',
        errorMessage: MICROSOFT_ERROR_MESSAGES[idx] ?? 'Microsoft 365 provisioning error',
      };
    }

    const digest = crypto
      .createHash('sha256')
      .update(request.stableIdempotencyKey)
      .digest('hex')
      .slice(0, 10);

    return {
      success: true,
      providerReference: `m365-${digest}`,
    };
  }
}
