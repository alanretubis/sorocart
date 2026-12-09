import { StrKey } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { formatMoney } from '@/lib/money';
import { parseRefundAmount } from '@/lib/refunds/parse';
import { horizonBaseUrl, NETWORK_PASSPHRASE, paymentsEnabled, usdcIssuer } from './paymentConfig';

type Json = Record<string, unknown>;
const object = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const unsupported = () => new ApiError(422, 'This transfer cannot be verified as a refund. Only plain Testnet XLM/USDC payments between original classic accounts with the order memo are supported.');
// Names the detail that differs, so the owner can compare it with the transaction they already sent.
const mismatch = (detail: string) => new ApiError(422, `${detail} Check the existing transaction before sending again.`);
export const unavailable = () => new ApiError(503, 'Refund not verified yet. Check the existing transaction before sending again.');
export interface RefundTransfer {
  hash: string; operationId: string; ledger: number; from: string; to: string;
  assetCode: 'XLM' | 'USDC'; assetIssuer: string | null; amount: Prisma.Decimal; memo: string; at: Date;
}
interface LedgerTransaction { hash: string; ledger: number; memo: string; at: Date; operations: Json[] }

async function json(url: string): Promise<Json> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw unavailable();
    // Bounded upstream data, independent of a possibly missing Content-Length header.
    const reader = res.body?.getReader();
    if (!reader) throw unavailable();
    const chunks: Uint8Array[] = []; let length = 0;
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        length += part.value.length;
        if (length > 2_000_000) { await reader.cancel(); throw unavailable(); }
        chunks.push(part.value);
      }
    } finally { reader.releaseLock(); }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!object(body)) throw unavailable();
    return body;
  } catch (error) { if (error instanceof ApiError) throw error; throw unavailable(); }
}

export async function readRefundTransaction(hash: string): Promise<LedgerTransaction> {
  if (!paymentsEnabled()) throw unsupported();
  const base = horizonBaseUrl();
  const root = await json(base);
  if (root.network_passphrase !== NETWORK_PASSPHRASE) throw unsupported();
  const tx = await json(`${base}/transactions/${hash}`);
  if (tx.hash !== hash || tx.successful !== true) throw unsupported();
  if (!Number.isSafeInteger(tx.ledger) || Number(tx.ledger) < 1 || !Number.isSafeInteger(tx.operation_count)
      || Number(tx.operation_count) < 1 || Number(tx.operation_count) > 1000) throw unavailable();
  if (tx.memo_type !== 'text' || typeof tx.memo !== 'string' || !tx.memo) throw unsupported();
  const at = new Date(String(tx.created_at));
  if (!Number.isFinite(at.getTime())) throw unavailable();
  const path = `/transactions/${hash}/operations`;
  let url = `${base}${path}?limit=200&order=asc`;
  const operations: Json[] = [];
  for (let page = 0; page < 5; page++) {
    const body = await json(url);
    const records = object(body._embedded) ? body._embedded.records : null;
    if (!Array.isArray(records) || !records.every(object) || records.length > 200 || records.length === 0) throw unavailable();
    operations.push(...records);
    if (operations.length >= Number(tx.operation_count)) break;
    const next = object(body._links) && object(body._links.next) ? body._links.next.href : null;
    if (typeof next !== 'string') throw unavailable();
    let parsed: URL;
    try { parsed = new URL(next); } catch { throw unavailable(); }
    // Only carry a cursor onto the original fixed endpoint. Never follow an upstream host/path.
    const cursor = parsed.searchParams.get('cursor');
    if (!cursor || !/^\d+$/.test(cursor)) throw unavailable();
    url = `${base}${path}?limit=200&order=asc&cursor=${encodeURIComponent(cursor)}`;
  }
  if (operations.length !== tx.operation_count || operations.some((op) => op.transaction_hash !== hash || !/^\d+$/.test(String(op.id)))
      || new Set(operations.map((op) => op.id)).size !== operations.length) throw unavailable();
  return { hash, ledger: Number(tx.ledger), memo: tx.memo, at, operations };
}

function transfer(tx: LedgerTransaction, op: Json): RefundTransfer {
  if (op.type !== 'payment' || typeof op.from !== 'string' || typeof op.to !== 'string'
      || !StrKey.isValidEd25519PublicKey(op.from) || !StrKey.isValidEd25519PublicKey(op.to) || op.from === op.to
      || op.from_muxed != null || op.to_muxed != null || op.source_account_muxed != null || op.source_account !== op.from) throw unsupported();
  let assetCode: 'XLM' | 'USDC'; let assetIssuer: string | null;
  if (op.asset_type === 'native') { assetCode = 'XLM'; assetIssuer = null; }
  else if (op.asset_type === 'credit_alphanum4' && op.asset_code === 'USDC' && op.asset_issuer === usdcIssuer() && usdcIssuer()) {
    assetCode = 'USDC'; assetIssuer = String(op.asset_issuer);
  } else throw unsupported();
  let amount: Prisma.Decimal;
  try { amount = parseRefundAmount(op.amount); } catch { throw unsupported(); }
  return { hash: tx.hash, operationId: String(op.id), ledger: tx.ledger, from: op.from, to: op.to, assetCode, assetIssuer, amount, memo: tx.memo, at: tx.at };
}

export async function originalRefundTransfer(order: {
  paidTxHash: string | null; paidAmount: Prisma.Decimal | null; total: Prisma.Decimal; assetCode: string; paymentMemo: string | null;
}, hash: string): Promise<RefundTransfer> {
  const tx = await readRefundTransaction(hash);
  if (tx.memo !== order.paymentMemo) throw unsupported();
  // Do not pick an arbitrary operation out of an ambiguous or unsupported transfer.
  const candidates = tx.operations.filter((op) => op.type === 'payment' && (order.assetCode.trim().toUpperCase() === 'XLM'
    ? op.asset_type === 'native' : op.asset_code === 'USDC' && op.asset_issuer === usdcIssuer()));
  if (candidates.length !== 1 || tx.operations.some((op) => String(op.type).startsWith('path_payment'))) throw unsupported();
  const found = transfer(tx, candidates[0]);
  if (found.assetCode !== order.assetCode.trim().toUpperCase() || found.amount.lt(order.total)) throw unsupported();
  if (hash === order.paidTxHash && (!order.paidAmount || !found.amount.eq(order.paidAmount))) throw unsupported();
  return found;
}

export async function verifyRefundTransfer(original: RefundTransfer, hash: string, amount: Prisma.Decimal): Promise<RefundTransfer> {
  if (hash === original.hash) throw mismatch('That is the original payment, not the refund.');
  const tx = await readRefundTransaction(hash);
  if (tx.operations.length !== 1) throw unsupported();
  const found = transfer(tx, tx.operations[0]);
  if (found.from !== original.to) throw mismatch('This transaction was not sent from the account that received the payment.');
  if (found.to !== original.from) throw mismatch('This transaction did not go to the original sending wallet.');
  if (found.assetCode !== original.assetCode || found.assetIssuer !== original.assetIssuer) throw mismatch('This transaction sent a different asset from the original payment.');
  if (found.memo !== original.memo) throw mismatch('This transaction does not carry the order memo.');
  if (!found.amount.eq(amount)) throw mismatch(`This transaction sent ${formatMoney(found.amount)} ${found.assetCode}, not ${formatMoney(amount)}.`);
  if (found.ledger < original.ledger || (found.ledger === original.ledger && BigInt(found.operationId) <= BigInt(original.operationId))) throw mismatch('This transaction is older than the original payment.');
  return found;
}
