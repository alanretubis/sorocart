import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { randomToken, tokenHash } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { sendShopperCode, shopperEmailEnabled } from './emailDelivery';
import { normalizeShopperEmail } from './shopperEmail';
import { createShopperSession } from './shopperSession';
import { publishedStoreId } from './store';

export const EMAIL_CODE_SECONDS = 600;
const MAX_ATTEMPTS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const invalid = () => new ApiError(400, 'That code is invalid or expired. Request a new code if needed.');
const limited = () => new ApiError(429, 'Too many code requests. Please wait before trying again.');

// A missing store reads as `replacement`; any other failure (the database) is thrown as it is.
const rethrowAs = (replacement: ApiError) => (error: unknown): never => {
  throw error instanceof ApiError && error.status === 404 ? replacement : error;
};
const digestCode = (token: string, code: string) => createHmac('sha256', token).update(code).digest();

async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034' || attempt >= 2) throw error;
    }
  }
}

// `storeKey` is the store's handle (or, from older clients, the owner's wallet: the first store).
export async function requestShopperEmailCode(storeKey: unknown, inputEmail: unknown): Promise<string> {
  if (!shopperEmailEnabled()) throw new ApiError(503, 'Email sign-in is unavailable.');
  const email = normalizeShopperEmail(inputEmail);
  if (!email) throw new ApiError(400, 'Enter a valid email address.');
  const store = { id: await publishedStoreId(storeKey).catch(rethrowAs(new ApiError(404, 'Store not found.'))) };

  const now = new Date();
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const tenMinutesAgo = new Date(now.getTime() - 600_000);
  const minuteAgo = new Date(now.getTime() - 60_000);
  const browserToken = randomToken();
  const browserHash = tokenHash(browserToken);
  const code = String(randomInt(10_000_000, 100_000_000));

  await serializable(async (tx) => {
    const addressRequests = await tx.shopperEmailCode.count({ where: { email, sentAt: { gt: dayAgo } } });
    const recent = await tx.shopperEmailCode.findFirst({ where: { email, storeId: store.id, sentAt: { gt: minuteAgo } }, select: { browserHash: true } });
    const storeRequests = await tx.shopperEmailCode.count({ where: { storeId: store.id, sentAt: { gt: tenMinutesAgo } } });
    if (addressRequests >= 8 || recent || storeRequests >= 60) throw limited();
    await tx.shopperEmailCode.create({ data: {
      browserHash, email, storeId: store.id, codeHash: digestCode(browserToken, code).toString('hex'),
      sentAt: now, expiresAt: new Date(now.getTime() + EMAIL_CODE_SECONDS * 1000),
    } });
  });
  const old = await prisma.shopperEmailCode.findMany({ where: { sentAt: { lte: dayAgo } }, take: 100, select: { browserHash: true } });
  if (old.length) await prisma.shopperEmailCode.deleteMany({ where: { browserHash: { in: old.map((row) => row.browserHash) } } });
  await sendShopperCode(email, code, browserHash);
  return browserToken;
}

export async function verifyShopperEmailCode(storeKey: unknown, inputCode: unknown, browserToken: string | null): Promise<string> {
  if (typeof inputCode !== 'string' || !/^\d{8}$/.test(inputCode) || !browserToken) throw invalid();
  const storeId = await publishedStoreId(storeKey).catch(rethrowAs(invalid()));
  const browserHash = tokenHash(browserToken);
  const session = await serializable(async (tx) => {
    const now = new Date();
    const eligible = { browserHash, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: MAX_ATTEMPTS }, storeId, store: { publishedAt: { not: null } } };
    const challenge = await tx.shopperEmailCode.findFirst({ where: eligible });
    if (!challenge) return null;
    const matches = timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), digestCode(browserToken, inputCode));
    const updated = await tx.shopperEmailCode.updateMany({
      where: eligible, data: matches ? { consumedAt: now } : { attempts: { increment: 1 } },
    });
    if (!matches || updated.count !== 1) return null;
    const existing = await tx.shopperAccount.findMany({
      where: { storeId: challenge.storeId, email: { equals: challenge.email, mode: 'insensitive' } }, select: { id: true }, take: 2,
    });
    if (existing.length > 1) return null;
    const account = existing[0] ?? await tx.shopperAccount.create({ data: { storeId: challenge.storeId, email: challenge.email }, select: { id: true } });
    return createShopperSession(account.id, tx);
  });
  if (!session) throw invalid();
  return session.token;
}
