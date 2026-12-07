import { Provider } from '../../domain/order.types';

export interface ProvisionMailboxRequest {
  orderId: string;
  mailboxId: string;
  emailAddress: string;
  domain: string;
  stableIdempotencyKey: string;
}

export type ProvisionMailboxResult =
  | {
      success: true;
      providerReference: string;
    }
  | {
      success: false;
      errorCode: string;
      errorMessage: string;
    };

export interface MailboxProviderOptions {
  failureRate?: number;
  randomFn?: () => number;
  delayMs?: number | (() => number);
}

export interface MailboxProvider {
  readonly provider: Provider;
  provisionMailbox(request: ProvisionMailboxRequest): Promise<ProvisionMailboxResult>;
}
