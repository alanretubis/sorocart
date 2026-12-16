import { StrKey } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { paymentsEnabled } from '@/lib/stellar/paymentConfig';

// Where the store receives payments: a saved address, or else the account's wallet (`ownerWallet`, null when
// the account has none yet: then there is no address until one is saved or a wallet is linked). `storeId` is a
// store the caller has verified the account owns, or null for an account with no store yet (the default address).
export async function getPaymentSettings(storeId: string | null, ownerWallet: string | null): Promise<{ address: string | null; isDefault: boolean; warnings: string[] }> {
  const store = storeId === null ? null : await prisma.store.findUnique({ where: { id: storeId }, select: { paymentAddress: true } });
  const address = store?.paymentAddress ?? ownerWallet;
  return { address, isDefault: !store?.paymentAddress, warnings: address === null ? [] : await warningsFor(address) };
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

// `null` or an empty string goes back to the default (null). Anything else must be a public key (G…);
// the message never repeats what was typed, so a pasted secret key is not echoed.
export function parsePaymentAddress(address: unknown): string | null {
  const value = address === null || address === undefined ? '' : address;
  if (typeof value !== 'string') throw invalid();
  const trimmed = value.trim();
  if (trimmed !== '' && !StrKey.isValidEd25519PublicKey(trimmed)) throw invalid();
  return trimmed === '' ? null : trimmed;
}

// `storeId` is a store the caller has verified the account owns; `ownerWallet` is that account's wallet, if any.
export async function setPaymentAddress(storeId: string, ownerWallet: string | null, address: unknown): Promise<{ address: string | null; isDefault: boolean }> {
  const paymentAddress = parsePaymentAddress(address);
  await prisma.store.update({ where: { id: storeId }, data: { paymentAddress } });
  return { address: paymentAddress ?? ownerWallet, isDefault: paymentAddress === null };
}

const invalid = () => new ApiError(400, 'Enter a valid Stellar address (it starts with G).');
