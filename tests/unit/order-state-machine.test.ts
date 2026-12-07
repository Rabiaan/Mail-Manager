import { describe, expect, it } from 'vitest';
import {
  assertOrderTransition,
  buildMailboxEmailAddress,
  canTransitionOrderStatus,
  getAllowedNextStatuses,
  isValidDomainName,
  isValidMailboxCount,
} from '../../src/features/orders/domain/order-state-machine';
import {
  ForbiddenError,
  InvalidStateTransitionError,
} from '../../src/features/orders/domain/order.errors';
import { OrderStatus, Role } from '../../src/features/orders/domain/order.types';

describe('order-state-machine', () => {
  it('allows valid system transitions', () => {
    expect(
      canTransitionOrderStatus(OrderStatus.PENDING, OrderStatus.PROVISIONING, 'SYSTEM'),
    ).toBe(true);
    expect(
      canTransitionOrderStatus(OrderStatus.PROVISIONING, OrderStatus.ACTIVE, 'SYSTEM'),
    ).toBe(true);
    expect(
      canTransitionOrderStatus(OrderStatus.PROVISIONING, OrderStatus.FAILED, 'SYSTEM'),
    ).toBe(true);
  });

  it('allows FAILED -> PENDING only for ADMIN', () => {
    expect(
      canTransitionOrderStatus(OrderStatus.FAILED, OrderStatus.PENDING, Role.ADMIN),
    ).toBe(true);
    expect(
      canTransitionOrderStatus(OrderStatus.FAILED, OrderStatus.PENDING, 'SYSTEM'),
    ).toBe(false);
    expect(
      canTransitionOrderStatus(OrderStatus.FAILED, OrderStatus.PENDING, Role.CUSTOMER),
    ).toBe(false);
  });

  it('rejects all customer-initiated transitions', () => {
    for (const from of Object.values(OrderStatus)) {
      for (const to of Object.values(OrderStatus)) {
        expect(canTransitionOrderStatus(from, to, Role.CUSTOMER)).toBe(false);
        expect(() => assertOrderTransition(from, to, Role.CUSTOMER)).toThrow(
          ForbiddenError,
        );
      }
    }
  });

  it('rejects every invalid state transition', () => {
    const invalidPairs: Array<[OrderStatus, OrderStatus]> = [
      [OrderStatus.PENDING, OrderStatus.ACTIVE],
      [OrderStatus.PENDING, OrderStatus.FAILED],
      [OrderStatus.PENDING, OrderStatus.PENDING],
      [OrderStatus.PROVISIONING, OrderStatus.PENDING],
      [OrderStatus.PROVISIONING, OrderStatus.PROVISIONING],
      [OrderStatus.ACTIVE, OrderStatus.PENDING],
      [OrderStatus.ACTIVE, OrderStatus.PROVISIONING],
      [OrderStatus.ACTIVE, OrderStatus.FAILED],
      [OrderStatus.FAILED, OrderStatus.ACTIVE],
      [OrderStatus.FAILED, OrderStatus.PROVISIONING],
      [OrderStatus.FAILED, OrderStatus.FAILED],
    ];

    for (const [from, to] of invalidPairs) {
      expect(canTransitionOrderStatus(from, to, Role.ADMIN)).toBe(false);
      expect(() => assertOrderTransition(from, to, Role.ADMIN)).toThrow(
        InvalidStateTransitionError,
      );
    }

    expect(getAllowedNextStatuses(OrderStatus.ACTIVE)).toEqual([]);
  });

  it('validates domain syntax and mailbox count boundaries', () => {
    expect(isValidDomainName('outreach-acme.com')).toBe(true);
    expect(isValidDomainName('SUB.MAIL-ACME.CO.UK')).toBe(true);
    expect(isValidDomainName('localhost')).toBe(false);
    expect(isValidDomainName('-bad.com')).toBe(false);
    expect(isValidDomainName('bad-.com')).toBe(false);
    expect(isValidDomainName('a.b')).toBe(false);

    expect(isValidMailboxCount(1)).toBe(true);
    expect(isValidMailboxCount(50)).toBe(true);
    expect(isValidMailboxCount(0)).toBe(false);
    expect(isValidMailboxCount(51)).toBe(false);
    expect(isValidMailboxCount(3.5)).toBe(false);
    expect(isValidMailboxCount('5')).toBe(false);

    expect(buildMailboxEmailAddress('Outreach-Acme.COM', 1)).toBe('inbox01@outreach-acme.com');
    expect(buildMailboxEmailAddress('outreach-acme.com', 12)).toBe('inbox12@outreach-acme.com');
  });
});
