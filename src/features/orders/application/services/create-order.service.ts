import crypto from 'node:crypto';
import {
  isValidDomainName,
  isValidMailboxCount,
  normalizeDomain,
} from '../../domain/order-state-machine';
import { ValidationError } from '../../domain/order.errors';
import { OrderDetail, Provider } from '../../domain/order.types';
import { OrderRepository } from '../../infrastructure/repositories/order.repository';

export interface CreateOrderCommand {
  customerId: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  idempotencyKey: string;
}

export interface CreateOrderResult {
  order: OrderDetail;
  created: boolean;
}

export function computeCanonicalOrderHash(
  domain: string,
  provider: Provider,
  mailboxCount: number,
): string {
  const canonicalPayload = JSON.stringify({
    domain: normalizeDomain(domain),
    provider,
    mailboxCount,
  });
  return crypto.createHash('sha256').update(canonicalPayload).digest('hex');
}

export class CreateOrderService {
  constructor(private readonly repository: OrderRepository) {}

  async execute(command: CreateOrderCommand): Promise<CreateOrderResult> {
    const domain = normalizeDomain(command.domain);
    if (!isValidDomainName(domain)) {
      throw new ValidationError('Invalid domain syntax.');
    }

    if (command.provider !== Provider.GOOGLE && command.provider !== Provider.MICROSOFT) {
      throw new ValidationError('Provider must be GOOGLE or MICROSOFT.');
    }

    if (!isValidMailboxCount(command.mailboxCount)) {
      throw new ValidationError('Mailbox count must be an integer between 1 and 50.');
    }

    const idempotencyKey = command.idempotencyKey.trim();
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new ValidationError('Idempotency-Key must be between 8 and 128 characters.');
    }

    const requestHash = computeCanonicalOrderHash(
      domain,
      command.provider,
      command.mailboxCount,
    );

    return this.repository.createOrderIdempotent({
      customerId: command.customerId,
      domain,
      provider: command.provider,
      mailboxCount: command.mailboxCount,
      idempotencyKey,
      requestHash,
    });
  }
}
