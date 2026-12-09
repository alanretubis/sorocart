import { StrKey } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { retryUpsert } from '@/lib/db/upsertRetry';
import { ApiError } from '@/lib/auth/http';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { paymentsEnabled } from '@/lib/stellar/paymentConfig';

// Where the owner receives payments: a saved address, or else the wallet they sign in with.
export async function getPaymentSettings(publicKey: string): Promise<{ address: string; isDefault: boolean; warnings: string[] }> {
  const store = await prisma.store.findFirst({ where: { user: { publicKey } }, select: { paymentAddress: true } });
  const address = store?.paymentAddress ?? publicKey;
  return { address, isDefault: !store?.paymentAddress, warnings: await warningsFor(address) };
}

// Advisory only: asking the network can fail, and that never blocks the owner.
async function warningsFor(address: string): Promise<string[]> {
  if (!paymentsEnabled()) return [];
  try {
    const status = await fetchAccountStatus(address);
    if (!status) return [];
    if (!status.exists) return ['This account does not exist on the network yet. Fund it before taking payments.'];
    if (status.usdcTrustline === false) return ['This account has no USDC trustline, so it cannot receive USDC.'];
    return [];
  } catch {
    return [];
  }
}

// `null` or an empty string goes back to the default. Anything else must be a public key (G…);
// the message never repeats what was typed, so a pasted secret key is not echoed.
export async function setPaymentAddress(publicKey: string, address: unknown): Promise<{ address: string; isDefault: boolean }> {
  const value = address === null || address === undefined ? '' : address;
  if (typeof value !== 'string') throw invalid();
  const trimmed = value.trim();
  if (trimmed !== '' && !StrKey.isValidEd25519PublicKey(trimmed)) throw invalid();
  const paymentAddress = trimmed === '' ? null : trimmed;
  const user = await retryUpsert(() => prisma.user.upsert({ where: { publicKey }, update: {}, create: { publicKey } }));
  await retryUpsert(() => prisma.store.upsert({
    where: { userId: user.id },
    update: { paymentAddress },
    create: { userId: user.id, layout: [], theme: {}, paymentAddress },
  }));
  return { address: paymentAddress ?? publicKey, isDefault: paymentAddress === null };
}

const invalid = () => new ApiError(400, 'Enter a valid Stellar address (it starts with G).');
