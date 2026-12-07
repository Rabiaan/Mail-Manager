import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { UnauthorizedError } from '../../features/orders/domain/order.errors';
import { Role, UserPublic } from '../../features/orders/domain/order.types';
import { OrderRepository } from '../../features/orders/infrastructure/repositories/order.repository';
import { serializeUser } from '../../features/orders/presentation/serializers/order.serializer';

interface TokenPayload {
  sub: string;
  role: Role;
  exp: number;
  jti: string;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const fallbackSecret = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : fallbackSecret;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function createSessionToken(userId: string, role: Role): string {
  const payload: TokenPayload = {
    sub: userId,
    role,
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto.randomUUID(),
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${base64UrlEncode(signature)}`;
}

export async function verifySessionToken(
  token: string,
  repository: OrderRepository,
): Promise<UserPublic> {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new UnauthorizedError('Invalid authentication token.');
  }

  const [encodedPayload, encodedSig] = parts;
  const expectedSig = base64UrlEncode(
    crypto
      .createHmac('sha256', getSigningSecret())
      .update(encodedPayload)
      .digest(),
  );

  const a = Buffer.from(encodedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new UnauthorizedError('Invalid authentication signature.');
  }

  let parsed: TokenPayload;
  try {
    parsed = JSON.parse(base64UrlDecode(encodedPayload)) as TokenPayload;
  } catch {
    throw new UnauthorizedError('Malformed authentication token.');
  }

  if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
    throw new UnauthorizedError('Session has expired. Please sign in again.');
  }

  const user = await repository.findUserById(parsed.sub);
  if (!user) {
    throw new UnauthorizedError('User account no longer exists.');
  }

  return serializeUser(user);
}

export async function authenticateWithCredentials(
  email: string,
  password: string,
  repository: OrderRepository,
): Promise<{ user: UserPublic; token: string }> {
  const user = await repository.findUserByEmail(email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const token = createSessionToken(user.id, user.role);
  return {
    user: serializeUser(user),
    token,
  };
}
