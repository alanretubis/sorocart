import { createHmac } from 'node:crypto';
import { StrKey } from '@stellar/stellar-sdk';

// Fystack keeps the key of a managed wallet; SoroCart asks it to create wallets and send withdrawals. Only its
// sandbox is used, where Stellar is Testnet, so no setting can make this move real money.
const SANDBOX = 'https://api.enterprise-sandbox.fystack.io';
const ASSETS = { XLM: 'c3f7a0b2-4d8e-4f26-8b3c-9e5d2f7a1b66', USDC: 'e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b' } as const;
const TIMEOUT_MS = 15_000;

export type ManagedAsset = keyof typeof ASSETS;
export interface FystackConfig { endpoint: string; apiKey: string; apiSecret: string }
export interface ProviderWithdrawal { id: string; status: string; txHash: string | null }

// `retry` is true when the service may have carried out the request, so it must be repeated with the same id and
// never treated as refused.
export class FystackError extends Error {
  constructor(readonly status: number | null, readonly retry: boolean, message: string) { super(message); this.name = 'FystackError'; }
}

// Managed wallet settings, or null until both keys are set. FYSTACK_TEST_ENDPOINT points the browser tests at a local
// stand-in and is honoured only on a loopback address.
export function fystackConfig(env: Record<string, string | undefined> = process.env): FystackConfig | null {
  const { FYSTACK_API_KEY, FYSTACK_API_SECRET, FYSTACK_TEST_ENDPOINT, STELLAR_NETWORK, NEXT_PUBLIC_STELLAR_NETWORK } = env;
  if (!FYSTACK_API_KEY || !FYSTACK_API_SECRET) return null;
  if ((STELLAR_NETWORK || 'testnet') !== 'testnet' || (NEXT_PUBLIC_STELLAR_NETWORK || 'testnet') !== 'testnet') return null;
  const local = FYSTACK_TEST_ENDPOINT && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(FYSTACK_TEST_ENDPOINT) ? FYSTACK_TEST_ENDPOINT : null;
  return { endpoint: local ?? SANDBOX, apiKey: FYSTACK_API_KEY, apiSecret: FYSTACK_API_SECRET };
}

async function call(config: FystackConfig, method: 'GET' | 'POST' | 'PUT', path: string, { query = '', body, id }: { query?: string; body?: object; id?: string } = {}): Promise<unknown> {
  const full = `/api/v1${path}`;
  // The signature covers these exact bytes, so the body is serialized once.
  const raw = body ? JSON.stringify(body) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac('sha256', config.apiSecret).update(`method=${method}&path=${full}&timestamp=${timestamp}&body=${raw}`).digest('hex');
  let response: Response;
  try {
    response = await fetch(`${config.endpoint}${full}${query}`, {
      method, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS), body: raw || undefined,
      headers: {
        'ACCESS-API-KEY': config.apiKey, 'ACCESS-TIMESTAMP': timestamp, 'ACCESS-SIGN': Buffer.from(digest).toString('base64'),
        'Content-Type': 'application/json', ...(id ? { 'X-Idempotency-Key': id } : {}),
      },
    });
  } catch { throw new FystackError(null, true, 'The wallet service did not answer'); }
  const answer = (await response.json().catch(() => null)) as { success?: boolean; data?: unknown } | null;
  if (response.ok && answer?.success) return answer.data;
  const unknown = response.ok || response.status === 409 || response.status === 429 || response.status >= 500;
  throw new FystackError(response.status, unknown, `The wallet service answered ${response.status}`);
}

const part = encodeURIComponent;
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const unexpected = () => new FystackError(200, true, 'The wallet service sent an unexpected answer');

export async function createWallet(config: FystackConfig, name: string): Promise<string> {
  const data = (await call(config, 'POST', '/wallets', { body: { name, wallet_type: 'standard', wallet_purpose: 'user' } })) as { wallet_id?: unknown } | null;
  const id = text(data?.wallet_id);
  if (!id) throw unexpected();
  return id;
}

export async function stellarAddress(config: FystackConfig, walletId: string): Promise<string> {
  const data = (await call(config, 'GET', `/wallets/${part(walletId)}/deposit-address`, { query: `?asset_id=${ASSETS.XLM}&address_type=stellar` })) as { address?: unknown } | null;
  const address = text(data?.address);
  if (!address || !StrKey.isValidEd25519PublicKey(address)) throw unexpected();
  return address;
}

// Lets the wallet hold USDC. The wallet needs some XLM first. Repeating it changes nothing.
export async function addUsdc(config: FystackConfig, walletId: string): Promise<void> {
  await call(config, 'PUT', `/wallets/${part(walletId)}/asset/${ASSETS.USDC}`);
}

// What can be withdrawn now, without amounts held by withdrawals on their way. Matched by asset id: anyone can issue
// an asset that calls itself USDC.
export async function readBalances(config: FystackConfig, walletId: string): Promise<Record<ManagedAsset, string>> {
  const data = await call(config, 'GET', `/wallets/${part(walletId)}/balances`);
  if (!Array.isArray(data)) throw unexpected();
  const of = (asset: ManagedAsset) => text((data as { asset_id?: unknown; available_balance?: unknown }[]).find((row) => row.asset_id === ASSETS[asset])?.available_balance) ?? '0';
  return { XLM: of('XLM'), USDC: of('USDC') };
}

function withdrawalFrom(data: unknown): ProviderWithdrawal {
  const row = data as { id?: unknown; status?: unknown; transaction?: { tx_hash?: unknown } | null } | null;
  const id = text(row?.id), status = text(row?.status);
  if (!id || !status) throw unexpected();
  return { id, status, txHash: text(row?.transaction?.tx_hash) };
}

// `id` is our record's id. The service carries out one withdrawal per id for 24 hours, so repeating it never pays twice.
export async function requestWithdrawal(config: FystackConfig, walletId: string, { id, assetCode, amount, destination }: { id: string; assetCode: ManagedAsset; amount: string; destination: string }): Promise<ProviderWithdrawal> {
  const data = (await call(config, 'POST', `/wallets/${part(walletId)}/request-withdrawal`, { id, body: { asset_id: ASSETS[assetCode], amount, recipient_address: destination } })) as { withdrawal?: unknown } | null;
  return withdrawalFrom(data?.withdrawal ?? data);
}

export async function readWithdrawal(config: FystackConfig, walletId: string, withdrawalId: string): Promise<ProviderWithdrawal> {
  return withdrawalFrom(await call(config, 'GET', `/wallets/${part(walletId)}/withdrawals/${part(withdrawalId)}`));
}
