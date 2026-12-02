import type { APIRequestContext } from '@playwright/test';
import { FAKE_HORIZON_URL } from './test-stellar';

export type FakeAsset = 'native' | { code: string; issuer: string };
export interface FakePayment {
  from?: string;
  to: string;
  amount: string;
  asset?: FakeAsset;
  memo?: string | null;
  memoType?: 'text' | 'id' | 'hash' | 'return' | 'none';
  successful?: boolean;
  hash?: string;
  type?: 'payment' | 'path_payment_strict_receive' | 'path_payment_strict_send';
  createdAt?: string;
}

// The fake Horizon keeps its state per receiving address, because the app's server (not the test's
// browser) is who asks it, and it carries no test cookie. Each test uses its own fresh address.
async function post(request: APIRequestContext, path: string, data: unknown): Promise<void> {
  const res = await request.post(`${FAKE_HORIZON_URL}${path}`, { data: data as Record<string, unknown> });
  if (!res.ok()) throw new Error(`fake Horizon ${path} failed (${res.status()})`);
}

export const fakeHorizon = {
  addPayment: (request: APIRequestContext, payment: FakePayment) => post(request, '/__payment', payment),
  /** `exists: false` makes the account a 404; `usdcIssuer` adds a USDC trustline for that issuer; `balance` (default 100) is its XLM and USDC balance. */
  setAccount: (request: APIRequestContext, address: string, opts: { exists: boolean; usdcIssuer?: string; balance?: string }) => post(request, '/__account', { address, ...opts }),
  /** While on, submitting a transaction from this source answers 504, as Horizon does when the network is slow. */
  submitTimeout: (request: APIRequestContext, address: string, on: boolean) => post(request, '/__submit-timeout', { address, on }),
  /** While on, every Horizon request for this address answers 500. */
  fail: (request: APIRequestContext, address: string, on: boolean) => post(request, '/__fail', { address, on }),
  /** While on, looking up this transaction (and its operations) answers 500, as during a Horizon outage. */
  failTransaction: (request: APIRequestContext, hash: string, on: boolean) => post(request, '/__fail', { address: hash, on }),
};
