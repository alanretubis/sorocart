import { prisma } from '@/lib/db/prisma';
import { isUniqueViolation } from '@/lib/db/uniqueViolation';
import { googleConfig } from '@/lib/shopper/googleConfig';
import {
  clientBinding, exchangeGoogleCode, googleAuthorizeUrl, googleOwnsAddress, OAUTH_STATE_SECONDS, purgeExpiredOAuthStates,
} from '@/lib/shopper/googleOAuth';
import { normalizeShopperEmail } from '@/lib/shopper/shopperEmail';
import { ApiError } from './http';
import { createOwnerSession } from './ownerSession';
import { randomToken, tokenHash } from './session';

export type OwnerGooglePurpose = 'sign-in' | 'link' | 'admin';
const SIGNED_IN = '/';
const ADMIN = '/admin';
const LINKED = '/?account=linked';

// A failed owner Google sign-in or link. The callback redirects to `returnPath`; nothing else about the
// failure reaches the address bar.
export class OwnerGoogleFailure extends ApiError {
  constructor(public readonly returnPath = '/?signin=failed', status = 400, message = 'Google sign-in failed') { super(status, message); }
}
const failed = () => new OwnerGoogleFailure();
const emailTaken = () => new OwnerGoogleFailure('/?account=email-taken', 409, 'This email is already used by another SoroCart account.');
const emailMismatch = () => new OwnerGoogleFailure('/?account=email-mismatch', 409, 'Use the Google account for your SoroCart email.');

// Starts an owner sign-in, or (with the signed-in account's `userId`) a link of Google to that account. 'admin' is
// the same sign-in, returning to /admin. Owners use the platform Google client only. Returns the browser token for the `oauth` cookie.
export async function startOwnerGoogle(purpose: OwnerGooglePurpose, userId?: string): Promise<{ authorizeUrl: string; browserToken: string }> {
  if (purpose !== 'sign-in' && purpose !== 'link' && purpose !== 'admin') throw new ApiError(400, 'Unknown Google sign-in purpose.');
  if (purpose === 'link' && !userId) throw new ApiError(401, 'Sign in to continue.');
  const config = googleConfig(undefined, 'owner');

  const now = new Date();
  await purgeExpiredOAuthStates(now);

  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken();
  const browserToken = randomToken();
  const link = purpose === 'link';
  await prisma.oAuthState.create({
    data: {
      kind: link ? 'OWNER_LINK' : 'OWNER_SIGN_IN', storeId: null, userId: link ? userId : null,
      stateHash: tokenHash(state), nonce, codeVerifier, googleClientBinding: clientBinding(config, browserToken),
      returnPath: link ? LINKED : purpose === 'admin' ? ADMIN : SIGNED_IN, browserHash: tokenHash(browserToken),
      expiresAt: new Date(now.getTime() + OAUTH_STATE_SECONDS * 1000),
    },
  });
  return { authorizeUrl: googleAuthorizeUrl(config, { state, nonce, codeVerifier, chooseAccount: true }), browserToken };
}

interface CallbackParams { code: string | null; state: string | null; error: string | null }
type GoogleOwner = { sub: string; email: string; googleOwnsAddress: boolean };

// Completes an owner flow from the browser that started it. A sign-in returns a new GOOGLE owner session; a
// link changes the account only and returns no session. Every failure is an OwnerGoogleFailure.
export async function completeOwnerGoogle(params: CallbackParams, browserToken: string | null): Promise<{ sessionToken?: string; returnPath: string }> {
  if (!params.state || params.state.length > 128 || !browserToken) throw failed();
  const row = await prisma.oAuthState.findUnique({ where: { stateHash: tokenHash(params.state) } });
  // Only an owner state completes here, and it is left alone otherwise: a shopper's state is never used up.
  const signIn = row?.kind === 'OWNER_SIGN_IN' && !row.userId;
  const link = row?.kind === 'OWNER_LINK' && Boolean(row.userId);
  if (!row || row.storeId || !(signIn || link) || row.expiresAt <= new Date()) throw failed();
  const admin = signIn && row.returnPath === ADMIN;
  const rowFailed = () => (admin ? new OwnerGoogleFailure(`${ADMIN}?signin=failed`) : failed());
  // Consume before any network call, so a replay finds nothing.
  const consumed = await prisma.oAuthState.deleteMany({
    where: { id: row.id, browserHash: tokenHash(browserToken), expiresAt: { gt: new Date() } },
  });
  if (consumed.count !== 1) throw rowFailed();
  if (params.error || !params.code || params.code.length > 2048) throw rowFailed();

  try {
    const config = googleConfig(undefined, 'owner');
    if (row.googleClientBinding !== clientBinding(config, browserToken)) throw rowFailed();
    const { identity: google, hostedDomain } = await exchangeGoogleCode(config, params.code, row.codeVerifier, row.nonce);
    // Owner emails are stored and looked up only in their normalized form.
    const email = normalizeShopperEmail(google.email);
    if (!email) throw rowFailed();
    const identity: GoogleOwner = { sub: google.sub, email, googleOwnsAddress: googleOwnsAddress(email, hostedDomain) };
    if (link) {
      await linkGoogle(row.userId!, identity);
      return { returnPath: LINKED };
    }
    const userId = await accountForGoogle(identity);
    const session = await createOwnerSession(userId, 'GOOGLE');
    return { sessionToken: session.token, returnPath: admin ? ADMIN : SIGNED_IN };
  } catch (error) {
    // Network errors, timeouts, bad JSON and bad claims all look the same to the owner.
    throw error instanceof OwnerGoogleFailure && !admin ? error : rowFailed();
  }
}

// The account for a Google sign-in: by googleSub, else by email under the Gmail/Workspace rule (an account
// linked to another Google subject is never reassigned), else a new `{ email, googleSub }` account. A
// concurrent sign-in that wins an insert is found on the second pass.
async function accountForGoogle(identity: GoogleOwner, retry = true): Promise<string> {
  const bySub = await prisma.user.findUnique({ where: { googleSub: identity.sub }, select: { id: true } });
  if (bySub) return bySub.id;
  try {
    const byEmail = await prisma.user.findUnique({ where: { email: identity.email }, select: { id: true, googleSub: true } });
    if (byEmail) {
      if (byEmail.googleSub || !identity.googleOwnsAddress) throw failed();
      const attached = await prisma.user.updateMany({ where: { id: byEmail.id, googleSub: null, email: identity.email }, data: { googleSub: identity.sub } });
      if (attached.count !== 1) throw failed();
      return byEmail.id;
    }
    const created = await prisma.user.create({ data: { email: identity.email, googleSub: identity.sub }, select: { id: true } });
    return created.id;
  } catch (error) {
    if (retry && isUniqueViolation(error)) return accountForGoogle(identity, false);
    throw error;
  }
}

// Adds Google to the signed-in account. The account keeps its email: a different Google email is refused, and
// an account without one takes the Google email unless another account has it. An account linked to another
// Google subject is never relinked.
async function linkGoogle(userId: string, identity: GoogleOwner): Promise<void> {
  const account = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, googleSub: true } });
  if (!account) throw failed();
  // Already linked to this Google account: nothing to change.
  if (account.googleSub === identity.sub) return;
  if (account.googleSub) throw failed();
  const holder = await prisma.user.findUnique({ where: { googleSub: identity.sub }, select: { id: true } });
  if (holder) throw emailTaken();
  if (account.email !== null && account.email !== identity.email) throw emailMismatch();
  if (account.email === null) {
    const emailHolder = await prisma.user.findUnique({ where: { email: identity.email }, select: { id: true } });
    if (emailHolder) throw emailTaken();
  }
  try {
    const linked = await prisma.user.updateMany({
      where: { id: userId, googleSub: null, email: account.email },
      data: { googleSub: identity.sub, email: identity.email },
    });
    if (linked.count !== 1) throw failed();
  } catch (error) {
    // Another account took this email or Google account at the same moment.
    if (isUniqueViolation(error)) throw emailTaken();
    throw error;
  }
}
