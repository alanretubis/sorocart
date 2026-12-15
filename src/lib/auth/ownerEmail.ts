import { randomInt, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { isUniqueViolation } from '@/lib/db/uniqueViolation';
import { OWNER_CODE_COPY, sendCode, shopperEmailEnabled } from '@/lib/shopper/emailDelivery';
import { normalizeShopperEmail } from '@/lib/shopper/shopperEmail';
import { digestCode, serializable } from './emailCode';
import { ApiError } from './http';
import { randomToken, tokenHash } from './session';

export const OWNER_EMAIL_CODE_SECONDS = 600;
const MAX_ATTEMPTS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const PER_ADDRESS_PER_DAY = 8;
const PLATFORM_PER_TEN_MINUTES = 200;
const invalid = () => new ApiError(400, 'That code is invalid or expired. Request a new code if needed.');
const limited = () => new ApiError(429, 'Too many code requests. Please wait before trying again.');
const conflict = () => new ApiError(409, 'This email is already used by another SoroCart account.');
const hasEmail = () => new ApiError(409, 'This account already has an email.');

// Emails a sign-in code and returns the browser token for the `owner-email-code` cookie. With `linkUserId` (a
// signed-in account adding this email) the code is bound to that account and can only link it, never sign in.
// Owner emails are normalized with the shopper normalizer, for every write and lookup.
export async function requestOwnerEmailCode(inputEmail: unknown, linkUserId?: string): Promise<string> {
  if (!shopperEmailEnabled()) throw new ApiError(503, 'Email sign-in is unavailable.');
  const email = normalizeShopperEmail(inputEmail);
  if (!email) throw new ApiError(400, 'Enter a valid email address.');

  const now = new Date();
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const tenMinutesAgo = new Date(now.getTime() - 600_000);
  const minuteAgo = new Date(now.getTime() - 60_000);
  const browserToken = randomToken();
  const browserHash = tokenHash(browserToken);
  const code = String(randomInt(10_000_000, 100_000_000));

  await serializable(async (tx) => {
    const addressRequests = await tx.ownerEmailCode.count({ where: { email, sentAt: { gt: dayAgo } } });
    const recent = await tx.ownerEmailCode.findFirst({ where: { email, sentAt: { gt: minuteAgo } }, select: { browserHash: true } });
    const platformRequests = await tx.ownerEmailCode.count({ where: { sentAt: { gt: tenMinutesAgo } } });
    if (addressRequests >= PER_ADDRESS_PER_DAY || recent || platformRequests >= PLATFORM_PER_TEN_MINUTES) throw limited();
    await tx.ownerEmailCode.create({ data: {
      browserHash, email, userId: linkUserId ?? null, codeHash: digestCode(browserToken, code).toString('hex'),
      sentAt: now, expiresAt: new Date(now.getTime() + OWNER_EMAIL_CODE_SECONDS * 1000),
    } });
  });
  // Rows older than a day no longer count toward any limit.
  await prisma.ownerEmailCode.deleteMany({ where: { sentAt: { lte: dayAgo } } });
  await sendCode(email, code, browserHash, OWNER_CODE_COPY);
  return browserToken;
}

type Outcome = { userId: string } | 'invalid' | 'conflict' | 'has-email';

// Redeems a code from the browser that requested it. Without `linkUserId`: the account with that email,
// created (email only) if none has it. With `linkUserId`: sets the email on an account that has none (409 if
// another account has it), succeeds unchanged if it already has this email, and is 409 if it has another one.
// Never creates a session; the sign-in route does that.
export async function verifyOwnerEmailCode(inputCode: unknown, browserToken: string | null, linkUserId?: string): Promise<{ userId: string }> {
  if (typeof inputCode !== 'string' || !/^\d{8}$/.test(inputCode) || !browserToken) throw invalid();
  const code = inputCode;
  const browserHash = tokenHash(browserToken);

  const redeem = () => serializable(async (tx): Promise<Outcome> => {
    const now = new Date();
    const eligible = { browserHash, userId: linkUserId ?? null, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: MAX_ATTEMPTS } };
    const challenge = await tx.ownerEmailCode.findFirst({ where: eligible });
    if (!challenge) return 'invalid';
    const matches = timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), digestCode(browserToken, code));
    const updated = await tx.ownerEmailCode.updateMany({
      where: eligible, data: matches ? { consumedAt: now } : { attempts: { increment: 1 } },
    });
    if (!matches || updated.count !== 1) return 'invalid';

    const holder = await tx.user.findUnique({ where: { email: challenge.email }, select: { id: true } });
    if (!linkUserId) {
      const account = holder ?? await tx.user.create({ data: { email: challenge.email }, select: { id: true } });
      return { userId: account.id };
    }
    // Changing an account's email is not supported: an account that has an email keeps it.
    const account = await tx.user.findUnique({ where: { id: linkUserId }, select: { email: true } });
    if (!account) return 'invalid';
    if (account.email === challenge.email) return { userId: linkUserId };
    if (account.email !== null) return 'has-email';
    if (holder) return 'conflict';
    const linked = await tx.user.updateMany({ where: { id: linkUserId, email: null }, data: { email: challenge.email } });
    return linked.count === 1 ? { userId: linkUserId } : 'has-email';
  });

  let outcome: Outcome;
  try {
    outcome = await redeem();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Another request took this email at the same moment. The failed transaction left the code unused, so
    // redeem once more: sign-in now finds that account, and a link gets 'conflict' with the code used up.
    outcome = await redeem();
  }
  if (outcome === 'conflict') throw conflict();
  if (outcome === 'has-email') throw hasEmail();
  if (outcome === 'invalid') throw invalid();
  return outcome;
}
