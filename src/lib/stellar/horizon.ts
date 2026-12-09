import { horizonBaseUrl, usdcIssuer } from './paymentConfig';
import type { HorizonPayment } from './payment';

const TIMEOUT_MS = 10_000;
const MAX_PAGES = 3;
const PAGE_SIZE = 200;
const PAYMENT_TYPES = ['payment', 'path_payment_strict_receive', 'path_payment_strict_send'] as const;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

// One payment operation joined with its transaction, or null if it is not one we can use. The transaction
// comes from Horizon's join, or is passed in when it was fetched on its own.
function normalize(raw: unknown, joined?: Json): HorizonPayment | null {
  if (!isObject(raw)) return null;
  const type = PAYMENT_TYPES.find((t) => t === raw.type);
  const tx = joined ?? raw.transaction;
  const to = str(raw.to);
  const amount = str(raw.amount);
  const hash = str(raw.transaction_hash);
  const createdAt = str(raw.created_at);
  if (!type || !isObject(tx) || !to || !amount || !hash || !createdAt) return null;
  let asset: HorizonPayment['asset'];
  if (raw.asset_type === 'native') asset = { native: true };
  else {
    const code = str(raw.asset_code);
    const issuer = str(raw.asset_issuer);
    if (!code || !issuer) return null;
    asset = { native: false, code, issuer };
  }
  return {
    transactionHash: hash,
    transactionSuccessful: joined ? tx.successful === true : raw.transaction_successful === true && tx.successful !== false,
    createdAt,
    type,
    to,
    asset,
    amount,
    memoType: str(tx.memo_type),
    memo: str(tx.memo),
  };
}

async function getJson(url: string): Promise<{ status: number; body: unknown } | null> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    return { status: res.status, body: res.ok ? await res.json() : null };
  } catch {
    return null;
  }
}

// The receiving address's recent payments, newest first, each joined with its transaction. Reads at most
// three pages and stops once payments are older than `sinceMs`. Any failure returns what was gathered.
export async function fetchRecentPayments(address: string, opts: { sinceMs: number }): Promise<HorizonPayment[]> {
  const base = horizonBaseUrl();
  const origin = new URL(base).origin;
  let url = `${base}/accounts/${encodeURIComponent(address)}/payments?order=desc&limit=${PAGE_SIZE}&include_failed=false&join=transactions`;
  const out: HorizonPayment[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await getJson(url);
    if (!result || !isObject(result.body)) break;
    const embedded = result.body._embedded;
    const records = isObject(embedded) && Array.isArray(embedded.records) ? embedded.records : null;
    if (!records || records.length === 0) break;
    const payments = records.map((r) => normalize(r)).filter((p): p is HorizonPayment => p !== null);
    out.push(...payments);
    const oldest = records.map((r) => (isObject(r) ? Date.parse(String(r.created_at)) : NaN)).filter((t) => !Number.isNaN(t)).pop();
    if (oldest !== undefined && oldest < opts.sinceMs) break;
    const links = result.body._links;
    const next = isObject(links) && isObject(links.next) ? str(links.next.href) : null;
    if (!next) break;
    // Rebuilt on our own Horizon, so a response can never send us to another host.
    try { const n = new URL(next); url = `${origin}${n.pathname}${n.search}`; } catch { break; }
  }
  return out;
}

// The payment operations of one transaction, each joined with that transaction's memo and outcome. Null
// when Horizon failed or does not know the hash (yet); the caller then leaves the order as it is.
export async function fetchTransactionPayments(hash: string): Promise<HorizonPayment[] | null> {
  const base = `${horizonBaseUrl()}/transactions/${encodeURIComponent(hash)}`;
  const tx = await getJson(base);
  if (!tx || tx.status !== 200 || !isObject(tx.body)) return null;
  const ops = await getJson(`${base}/payments?limit=${PAGE_SIZE}`);
  if (!ops || ops.status !== 200 || !isObject(ops.body)) return null;
  const embedded = ops.body._embedded;
  if (!isObject(embedded) || !Array.isArray(embedded.records)) return null;
  const joined = tx.body;
  return embedded.records.map((r) => normalize(r, joined)).filter((p): p is HorizonPayment => p !== null);
}

// Whether the receiving account exists and can hold USDC. Advisory: null means Horizon could not say.
export async function fetchAccountStatus(address: string): Promise<{ exists: boolean; usdcTrustline: boolean | null } | null> {
  const result = await getJson(`${horizonBaseUrl()}/accounts/${encodeURIComponent(address)}`);
  if (!result) return null;
  if (result.status === 404) return { exists: false, usdcTrustline: null };
  if (!isObject(result.body)) return null;
  const issuer = usdcIssuer();
  if (!issuer) return { exists: true, usdcTrustline: null };
  if (!Array.isArray(result.body.balances)) return { exists: true, usdcTrustline: null };
  const trustline = result.body.balances.some((b) => isObject(b) && b.asset_code === 'USDC' && b.asset_issuer === issuer);
  return { exists: true, usdcTrustline: trustline };
}
