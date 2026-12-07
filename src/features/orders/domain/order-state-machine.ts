import { ForbiddenError, InvalidStateTransitionError } from './order.errors';
import { OrderStatus, Role } from './order.types';

export type TransitionActor = Role | 'SYSTEM';

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  [OrderStatus.PENDING]: [OrderStatus.PROVISIONING],
  [OrderStatus.PROVISIONING]: [OrderStatus.ACTIVE, OrderStatus.FAILED],
  [OrderStatus.FAILED]: [OrderStatus.PENDING],
  [OrderStatus.ACTIVE]: [],
};

const DOMAIN_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

export function getAllowedNextStatuses(status: OrderStatus): readonly OrderStatus[] {
  return ALLOWED_TRANSITIONS[status];
}

export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus,
  actor: TransitionActor,
): boolean {
  if (actor === Role.CUSTOMER) {
    return false;
  }

  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    return false;
  }

  // FAILED -> PENDING is strictly an admin retry transition.
  if (from === OrderStatus.FAILED && to === OrderStatus.PENDING) {
    return actor === Role.ADMIN;
  }

  // Worker/system transitions handle PENDING -> PROVISIONING -> ACTIVE/FAILED.
  return actor === 'SYSTEM' || actor === Role.ADMIN;
}

export function assertOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  actor: TransitionActor,
): void {
  if (actor === Role.CUSTOMER) {
    throw new ForbiddenError('Customers cannot directly change order statuses.');
  }

  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new InvalidStateTransitionError(
      `Invalid order status transition from ${from} to ${to}.`,
    );
  }

  if (from === OrderStatus.FAILED && to === OrderStatus.PENDING && actor !== Role.ADMIN) {
    throw new ForbiddenError('Only administrators may retry a failed order.');
  }
}

export function normalizeDomain(rawDomain: string): string {
  return rawDomain.trim().toLowerCase();
}

export function isValidDomainName(rawDomain: string): boolean {
  const domain = normalizeDomain(rawDomain);
  if (domain.length < 4 || domain.length > 253) {
    return false;
  }
  return DOMAIN_REGEX.test(domain);
}

export function isValidMailboxCount(count: unknown): count is number {
  return typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= 50;
}

export function generateMailboxLocalPart(index: number): string {
  const padded = String(index).padStart(2, '0');
  return `inbox${padded}`;
}

export function buildMailboxEmailAddress(domain: string, mailboxIndex: number): string {
  return `${generateMailboxLocalPart(mailboxIndex)}@${normalizeDomain(domain)}`;
}
