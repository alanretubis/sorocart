import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { logError } from '@/lib/log';

const WINDOW_SECONDS = 10 * 60;

// Requests one network address may make in ten minutes. People in one building can share an address, so these stop
// scripts, not a busy room. Emailed codes also have their own limits per email address.
export const LIMITS = { emailCode: 20, signIn: 60, checkout: 20, contact: 5, newsletter: 10 } as const;
export type LimitName = keyof typeof LIMITS;

const LIMITED = 'Too many requests. Please wait a few minutes and try again.';

// The caller's address. The last entry is the one our own proxy added (Vercel replaces the whole header); earlier ones
// are whatever the caller sent. An IPv6 caller controls a whole /64, so that counts as one.
export function clientAddress(request: Request): string {
  const address = (request.headers.get('x-forwarded-for') ?? '').split(',').at(-1)!.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  if (isIP(address) === 4) return address;
  if (isIP(address) !== 6) return 'unknown';
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':');
}

// Counts this request, and refuses it with 429 once the address has used up `name` for the current ten minutes.
// Counts live in the database because several copies of the app run at once. If they cannot be read the request goes
// on: a limiter failure must not stop sign-in or checkout.
export async function enforceLimit(request: Request, name: LimitName, now = new Date()): Promise<void> {
  let address = clientAddress(request);
  // Every browser test comes from one address: there, only a request that names a test client is counted.
  if (process.env.E2E_CLOCK === '1') {
    const client = request.headers.get('x-sorocart-test-client');
    if (!client) return;
    address = client;
  }
  const window = Math.floor(now.getTime() / 1000 / WINDOW_SECONDS);
  const expiresAt = new Date((window + 1) * WINDOW_SECONDS * 1000);
  // Keyed, so the table never shows who called.
  const key = createHmac('sha256', process.env.NEXTAUTH_SECRET ?? '').update(`${name}|${address}|${window}`).digest('hex');
  let count: number;
  try {
    ({ count } = await prisma.rateLimit.upsert({ where: { key }, create: { key, count: 1, expiresAt }, update: { count: { increment: 1 } } }));
    if (count === 1) await prisma.rateLimit.deleteMany({ where: { expiresAt: { lt: now } } });
  } catch (error) {
    logError('rate limit unavailable', error, { limit: name });
    return;
  }
  if (count > LIMITS[name]) throw new ApiError(429, LIMITED, undefined, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
}
