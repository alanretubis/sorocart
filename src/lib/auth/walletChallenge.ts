import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from './http';
import { appOrigin, CHALLENGE_SECONDS, randomToken, tokenHash } from './session';
import { accountForWallet, createOwnerSession } from './ownerSession';

export const signedMessageHash = (message: string) => createHash('sha256')
  .update('Stellar Signed Message:\n', 'utf8').update(message, 'utf8').digest();

function validKey(value: unknown): value is string {
  return typeof value === 'string' && StrKey.isValidEd25519PublicKey(value);
}

// What a signed challenge allows. The action line is part of the signed message, so a signature for one
// purpose is never accepted for the other.
export type ChallengePurpose = 'sign-in' | 'link';
const PURPOSE: Record<ChallengePurpose, { title: string; action: string }> = {
  'sign-in': { title: 'Sign in to SoroCart', action: 'Action: authenticate store owner' },
  link: { title: 'Link a wallet to your SoroCart account', action: 'Action: link wallet to signed-in account' },
};

// Never use an arbitrary client-supplied message for verification.
export async function issueChallenge(publicKey: unknown, browserToken: string, purpose: ChallengePurpose = 'sign-in') {
  if (!validKey(publicKey)) throw new ApiError(400, 'A classic Stellar public key is required');
  const origin = appOrigin();
  const network = process.env.NEXT_PUBLIC_STELLAR_NETWORK || 'testnet';
  if (network !== 'testnet') throw new ApiError(503, 'Wallet authentication is configured for Testnet only');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CHALLENGE_SECONDS * 1000);
  const message = [
    PURPOSE[purpose].title, `Origin: ${origin}`, `Account: ${publicKey}`, 'Network: testnet',
    PURPOSE[purpose].action, `Nonce: ${randomToken()}`, `Issued at: ${now.toISOString()}`,
    `Expires at: ${expiresAt.toISOString()}`, 'This message does not authorize a payment or transaction.',
  ].join('\n');
  // Bound cleanup work per request. Expiry checks remain authoritative.
  const oldChallenges = await prisma.walletChallenge.findMany({ where: { expiresAt: { lte: now } }, select: { id: true }, take: 100 });
  const oldSessions = await prisma.ownerSession.findMany({ where: { expiresAt: { lte: now } }, select: { tokenHash: true }, take: 100 });
  await prisma.walletChallenge.deleteMany({ where: { id: { in: oldChallenges.map((row) => row.id) }, expiresAt: { lte: now } } });
  await prisma.ownerSession.deleteMany({ where: { tokenHash: { in: oldSessions.map((row) => row.tokenHash) }, expiresAt: { lte: now } } });
  return prisma.walletChallenge.create({ data: { publicKey, message, origin, network, browserHash: tokenHash(browserToken), expiresAt } });
}

// The challenge, if `signature` is its wallet's signature for `purpose`, bound to this browser and unexpired.
// It is not consumed here.
async function checkedChallenge(id: unknown, signature: unknown, browserToken: string | null, purpose: ChallengePurpose) {
  if (typeof id !== 'string' || id.length > 128 || typeof signature !== 'string' || !browserToken) throw new ApiError(400, 'Invalid wallet proof');
  // Freighter returns the 64-byte SEP-53 signature as base64.
  if (!/^[A-Za-z0-9+/]{86}==$/.test(signature)) throw new ApiError(400, 'Invalid wallet proof');
  const challenge = await prisma.walletChallenge.findUnique({ where: { id } });
  const now = new Date();
  if (!challenge || challenge.expiresAt <= now || challenge.browserHash !== tokenHash(browserToken)
      || challenge.origin !== appOrigin() || challenge.network !== 'testnet'
      || (process.env.NEXT_PUBLIC_STELLAR_NETWORK || 'testnet') !== 'testnet'
      || !challenge.message.split('\n').includes(PURPOSE[purpose].action)) throw new ApiError(400, 'Invalid or expired wallet proof');
  if (!Keypair.fromPublicKey(challenge.publicKey).verify(signedMessageHash(challenge.message), Buffer.from(signature, 'base64'))) {
    throw new ApiError(400, 'Invalid wallet proof');
  }
  return challenge;
}

// Proof for linking: the wallet the browser proved it holds. The challenge is consumed, so a proof links once.
export async function verifyLinkChallenge(id: unknown, signature: unknown, browserToken: string | null): Promise<string> {
  const challenge = await checkedChallenge(id, signature, browserToken, 'link');
  const consumed = await prisma.walletChallenge.deleteMany({ where: { id: challenge.id, browserHash: challenge.browserHash, expiresAt: { gt: new Date() } } });
  if (consumed.count !== 1) throw new ApiError(400, 'Invalid or expired wallet proof');
  return challenge.publicKey;
}

export async function verifyChallenge(id: unknown, signature: unknown, browserToken: string | null, priorToken: string | null) {
  const challenge = await checkedChallenge(id, signature, browserToken, 'sign-in');
  // The wallet's account, or a new wallet-only one. Found before the transaction: a lost insert race would
  // abort it. Only a valid signature gets here, so only the key holder can create the account.
  const account = await accountForWallet(challenge.publicKey);
  const session = await prisma.$transaction(async (tx) => {
    const consumed = await tx.walletChallenge.deleteMany({ where: { id: challenge.id, browserHash: challenge.browserHash, expiresAt: { gt: new Date() } } });
    if (consumed.count !== 1) throw new ApiError(400, 'Invalid or expired wallet proof');
    if (priorToken) await tx.ownerSession.deleteMany({ where: { tokenHash: tokenHash(priorToken) } });
    return createOwnerSession(account.id, 'WALLET', tx);
  });
  return { token: session.token, userId: account.id, publicKey: challenge.publicKey, expiresAt: session.expiresAt };
}
