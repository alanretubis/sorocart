import { createHmac, randomUUID } from 'node:crypto';

// Gaian turns USDC into a bank payment. Only its sandbox is used, where Stellar is Testnet and the bank payment is
// simulated, so no setting can make this move real money.
const SANDBOX = 'https://sandbox.gaian.network';
const TIMEOUT_MS = 20_000;
const STELLAR = 148;

export interface GaianConfig { endpoint: string; apiKey: string; apiSecret: string }
export interface Quote { quoteId: string; amount: string; fee: string; fiatAmount: number; fiatCurrency: string; bankName: string | null; accountName: string | null; accountEnd: string | null; expiresAt: Date }
export interface ProviderOrder { orderId: string; transaction: string; depositAddress: string; memo: string }
export type OrderState = 'awaiting' | 'working' | 'completed' | 'failed';

// `code` is Gaian's own name for a refusal; null when there was no clear answer.
export class GaianError extends Error {
  constructor(readonly status: number | null, readonly code: string | null) { super(`The bank payout service answered ${status ?? 'nothing'}${code ? ` ${code}` : ''}`); this.name = 'GaianError'; }
}

// Null until both keys are set. GAIAN_TEST_ENDPOINT points the browser tests at a stand-in, on a loopback address only.
export function gaianConfig(env: Record<string, string | undefined> = process.env): GaianConfig | null {
  const { GAIAN_API_KEY, GAIAN_API_SECRET, GAIAN_TEST_ENDPOINT, NEXT_PUBLIC_STELLAR_NETWORK } = env;
  if (!GAIAN_API_KEY || !GAIAN_API_SECRET || (NEXT_PUBLIC_STELLAR_NETWORK || 'testnet') !== 'testnet') return null;
  const local = GAIAN_TEST_ENDPOINT && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(GAIAN_TEST_ENDPOINT) ? GAIAN_TEST_ENDPOINT : null;
  return { endpoint: local ?? SANDBOX, apiKey: GAIAN_API_KEY, apiSecret: GAIAN_API_SECRET };
}

type Json = Record<string, unknown>;
const part = encodeURIComponent;
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

async function call(config: GaianConfig, method: 'GET' | 'POST', path: string, payload?: Json): Promise<Json> {
  // Signed over the body with its keys sorted, which is also what is sent.
  const body = payload ? JSON.stringify(Object.fromEntries(Object.keys(payload).sort().map((key) => [key, payload[key]]))) : '';
  const timestamp = String(Math.floor(Date.now() / 1000));
  // base64url, but with the "=" padding Gaian insists on.
  const signature = createHmac('sha256', config.apiSecret).update(config.apiKey + method + path + body + timestamp).digest('base64').replace(/\+/g, '-').replace(/\//g, '_');
  let response: Response;
  try {
    response = await fetch(config.endpoint + path, {
      method, body: body || undefined, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'X-Gaian-Key': config.apiKey, 'X-Gaian-Signature': signature, 'X-Gaian-Timestamp': timestamp, 'X-Request-ID': randomUUID(), 'User-Agent': 'node', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch { throw new GaianError(null, null); }
  const answer = (await response.json().catch(() => null)) as { success?: boolean; data?: Json; error?: { code?: unknown } } | null;
  if (!response.ok || answer?.success === false || !answer) throw new GaianError(response.status, text(answer?.error?.code));
  return answer.data ?? (answer as Json);
}

export async function createPerson(config: GaianConfig): Promise<string> {
  const id = text((await call(config, 'POST', '/api/v2/users')).userId);
  if (!id) throw new GaianError(200, null);
  return id;
}

// A made-up identity: the sandbox approves it, and no owner has to hand over real documents to try a test payout.
export async function submitTestIdentity(config: GaianConfig, personId: string): Promise<void> {
  const unique = randomUUID();
  try {
    await call(config, 'POST', `/api/v2/users/${part(personId)}/kyc`, {
      email: `test-${unique}@example.com`, firstName: 'Test', lastName: 'Merchant', dateOfBirth: '1990-01-15', nationality: 'PH', type: 'PASSPORT',
      nationalId: `P${unique.replace(/-/g, '').slice(0, 12).toUpperCase()}`, issueDate: '2022-01-01', expiryDate: '2035-01-01',
      addressLine1: '1 Test Street', city: 'Cebu City', countryOfResidence: 'PH', occupation: 'OCC3',
    });
  } catch (error) {
    // Already submitted, by a request whose answer was lost.
    if (!(error instanceof GaianError && error.status === 409)) throw error;
  }
}

export async function marketStatus(config: GaianConfig, personId: string, country: string): Promise<string> {
  const { markets } = await call(config, 'GET', `/api/v2/users/${part(personId)}/markets`);
  return text((markets as Record<string, Json> | undefined)?.[country]?.status) ?? 'NOT_STARTED';
}

// The country of a bank QR code, and its amount when the code fixes one.
export async function readCode(config: GaianConfig, qrString: string, personId: string): Promise<{ country: string; amount: number | null } | null> {
  const data = await call(config, 'POST', '/api/v2/parseQr', { qrString, userId: personId });
  const country = text(data.country), amount = data.amount ?? (data.detailedQrInfo as Json | undefined)?.amount;
  if (data.isValid !== true || !country) return null;
  return { country, amount: Number(amount) > 0 ? Number(amount) : null };
}

export async function createQuote(config: GaianConfig, input: { qrString: string; amount: number; country: string; userId: string; fromAddress: string }): Promise<Quote> {
  const data = await call(config, 'POST', '/api/v2/quote', { ...input, chainId: STELLAR, settlementCurrency: 'USDC' });
  const quoteId = text(data.quoteId), amount = text(data.settlementAmount), fiatCurrency = text(data.fiatCurrency), expiresAt = new Date(String(data.expiresAt));
  const info = (data.qrInfo ?? {}) as Json;
  if (!quoteId || !amount || !/^\d+(\.\d{1,7})?$/.test(amount) || !fiatCurrency || data.chainId !== STELLAR || data.settlementCurrency !== 'USDC' || data.fiatAmount !== input.amount || Number.isNaN(expiresAt.getTime())) throw new GaianError(200, null);
  return {
    quoteId, amount, fiatAmount: input.amount, fiatCurrency, expiresAt,
    fee: Math.max(0, Number(amount) - Number(data.settlementBaseUsd ?? amount)).toFixed(2),
    bankName: text(info.bankName), accountName: text(info.beneficiaryName), accountEnd: text(info.accountNumber)?.slice(-4) ?? null,
  };
}

export async function placeOrder(config: GaianConfig, quoteId: string): Promise<ProviderOrder> {
  const data = await call(config, 'POST', '/api/v2/orders', { quoteId });
  const orderId = text(data.orderId), transaction = text(data.encodedTransaction), depositAddress = text(data.depositAddress), memo = text(data.memo);
  if (!orderId || !transaction || !depositAddress || !memo) throw new GaianError(200, null);
  return { orderId, transaction, depositAddress, memo };
}

export async function orderState(config: GaianConfig, orderId: string): Promise<OrderState> {
  const { status } = await call(config, 'GET', `/api/v2/orders/${part(orderId)}`);
  if (status === 0 || status === 1) return 'awaiting';
  if (status === 10) return 'completed';
  return status === 20 || status === 21 || status === 22 ? 'failed' : 'working';
}

// Tells Gaian which transaction paid the order. False while it cannot see that transaction yet.
export async function reportPayment(config: GaianConfig, orderId: string, transactionHash: string): Promise<boolean> {
  return (await call(config, 'POST', `/api/v2/orders/${part(orderId)}/verify`, { transactionHash })).status !== 0;
}
