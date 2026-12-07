import { z } from 'zod';
import { isValidDomainName, normalizeDomain } from '../../domain/order-state-machine';
import { OrderStatus, Provider } from '../../domain/order.types';

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

export const createOrderSchema = z.object({
  domain: z
    .string()
    .trim()
    .transform(normalizeDomain)
    .refine(isValidDomainName, {
      message: 'Enter a valid domain name (for example, outreach-acme.com).',
    }),
  provider: z.nativeEnum(Provider, {
    error: 'Provider must be GOOGLE or MICROSOFT.',
  }),
  mailboxCount: z.coerce
    .number()
    .int('Mailbox count must be a whole number.')
    .min(1, 'Mailbox count must be at least 1.')
    .max(50, 'Mailbox count cannot exceed 50.'),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency-Key header must be at least 8 characters.')
  .max(128, 'Idempotency-Key header cannot exceed 128 characters.')
  .regex(/^[a-zA-Z0-9._:-]+$/, 'Idempotency-Key contains invalid characters.');

export const listOrdersQuerySchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  provider: z.nativeEnum(Provider).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

export const orderIdParamSchema = z
  .string()
  .trim()
  .min(4)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid order identifier.');

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type ListOrdersQueryInput = z.infer<typeof listOrdersQuerySchema>;
