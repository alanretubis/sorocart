import { horizonBaseUrl, usdcIssuer } from '@/lib/stellar/paymentConfig';

const TIMEOUT_MS = 10_000;

export type StellarAccount = { balances?: { asset_code?: string; asset_issuer?: string }[] };

// The account on Stellar, or null before its first XLM.
export async function readAccount(address: string): Promise<StellarAccount | null> {
  const response = await fetch(`${horizonBaseUrl()}/accounts/${address}`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
  return (await response.json()) as StellarAccount;
}

// Whether the account can receive USDC.
export const holdsUsdc = (account: StellarAccount | null): boolean => (account?.balances ?? []).some((b) => b.asset_code === 'USDC' && b.asset_issuer === usdcIssuer());
