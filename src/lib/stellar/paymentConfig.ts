import { StrKey } from '@stellar/stellar-sdk';
import { appOrigin } from '@/lib/auth/session';

export const NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
const DEFAULT_HORIZON = 'https://horizon-testnet.stellar.org';
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

// Payments are Testnet-only, like wallet sign-in. Anything else leaves every order unpayable.
export function paymentsEnabled(): boolean {
  return (process.env.NEXT_PUBLIC_STELLAR_NETWORK || 'testnet') === 'testnet';
}

// A plain-http Horizon is accepted only when the app itself runs on a loopback address (browser tests
// use a fake Horizon there), so a stray variable can never point a deployed site at an insecure server.
export function horizonBaseUrl(): string {
  const value = (process.env.STELLAR_HORIZON_URL || '').trim();
  if (!value) return DEFAULT_HORIZON;
  let url: URL;
  try { url = new URL(value); } catch { return DEFAULT_HORIZON; }
  if (url.username || url.password) return DEFAULT_HORIZON;
  const local = LOOPBACK.includes(new URL(appOrigin()).hostname);
  if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url.origin + url.pathname.replace(/\/+$/, '');
  return DEFAULT_HORIZON;
}

// USDC is recognised by code and issuer. The issuer comes only from configuration.
export function usdcIssuer(): string | null {
  const value = process.env.STELLAR_USDC_ISSUER;
  return value && StrKey.isValidEd25519PublicKey(value) ? value : null;
}
