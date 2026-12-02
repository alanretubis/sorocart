/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { originalRefundTransfer, readRefundTransaction, verifyRefundTransfer } from '../refundEvidence';

const BUYER = Keypair.random().publicKey(); const STORE = Keypair.random().publicKey(); const ISSUER = Keypair.random().publicKey();
const ORIGINAL = 'ab'.repeat(32); const REFUND = 'cd'.repeat(32); const MEMO = 'SC-ABC234DEFG';
const PASS = 'Test SDF Network ; September 2015';
const order = { paidTxHash: ORIGINAL, paidAmount: new Prisma.Decimal(20), total: new Prisma.Decimal(20), assetCode: 'XLM', paymentMemo: MEMO };
const op = (hash = ORIGINAL, extra: Record<string, unknown> = {}) => ({
  id: hash === ORIGINAL ? '1001' : '2001', transaction_hash: hash, type: 'payment', from: hash === ORIGINAL ? BUYER : STORE,
  to: hash === ORIGINAL ? STORE : BUYER, source_account: hash === ORIGINAL ? BUYER : STORE, asset_type: 'native', amount: hash === ORIGINAL ? '20.0000000' : '5.0000000', ...extra,
});
let originalOps: Record<string, unknown>[]; let refundOps: Record<string, unknown>[];
let network: string; let refundMeta: Record<string, unknown>; let originalMeta: Record<string, unknown>;
beforeEach(() => {
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_HORIZON_URL: 'http://localhost:3102', STELLAR_USDC_ISSUER: ISSUER });
  originalOps = [op()]; refundOps = [op(REFUND)]; network = PASS; refundMeta = {}; originalMeta = {};
  global.fetch = jest.fn(async (url) => {
    const path = String(url);
    if (path === 'http://localhost:3102') return Response.json({ network_passphrase: network });
    const refund = path.includes(REFUND); const hash = refund ? REFUND : ORIGINAL; const records = refund ? refundOps : originalOps;
    if (path.includes('/operations')) return Response.json({ _embedded: { records } });
    return Response.json({ hash, successful: true, ledger: refund ? 2 : 1, operation_count: records.length, memo_type: 'text', memo: MEMO, created_at: '2026-11-23T01:00:00Z', ...(refund ? refundMeta : originalMeta) });
  });
});
test('verifies a partial XLM refund to the original sender even if the transaction fee payer differs', async () => {
  refundMeta.source_account = Keypair.random().publicKey();
  const original = await originalRefundTransfer(order, ORIGINAL);
  expect(await verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).toMatchObject({ from: STORE, to: BUYER, amount: new Prisma.Decimal(5), memo: MEMO });
});
test('verifies configured USDC and rejects another issuer', async () => {
  for (const p of [...originalOps, ...refundOps]) Object.assign(p, { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: ISSUER });
  const original = await originalRefundTransfer({ ...order, assetCode: 'USDC' }, ORIGINAL);
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).resolves.toMatchObject({ assetIssuer: ISSUER });
  refundOps[0].asset_issuer = Keypair.random().publicKey();
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).rejects.toMatchObject({ status: 422 });
});
test.each([
  { from: BUYER }, { to: STORE }, { amount: '6' }, { amount: '1e1' }, { type: 'path_payment_strict_receive' },
  { from_muxed: 'M...' }, { source_account: BUYER }, { to_muxed_id: '1', to_muxed: 'M...' },
])('rejects mismatching refund operation %p', async (change) => {
  Object.assign(refundOps[0], change);
  const original = await originalRefundTransfer(order, ORIGINAL);
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).rejects.toMatchObject({ status: 422 });
});
test.each([{ successful: false }, { memo: 'wrong' }, { memo_type: 'id' }, { hash: ORIGINAL }, { ledger: 0 }])('rejects invalid transaction evidence %p', async (change) => {
  refundMeta = change;
  const original = await originalRefundTransfer(order, ORIGINAL);
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).rejects.toBeDefined();
});
test('rejects refunds before or equal to the original operation, including the same ledger', async () => {
  refundMeta.ledger = 1; refundOps[0].id = '1001';
  const original = await originalRefundTransfer(order, ORIGINAL);
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).rejects.toMatchObject({ status: 422 });
  refundOps[0].id = '1002';
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).resolves.toBeDefined();
});
test('rejects ambiguous original payments, unrecorded amounts and multi-operation refunds', async () => {
  originalOps.push(op(ORIGINAL, { id: '1002' }));
  await expect(originalRefundTransfer(order, ORIGINAL)).rejects.toMatchObject({ status: 422 });
  originalOps.pop(); originalOps[0].amount = '21';
  await expect(originalRefundTransfer(order, ORIGINAL)).rejects.toMatchObject({ status: 422 });
  originalOps[0].amount = '20'; const original = await originalRefundTransfer(order, ORIGINAL);
  refundOps.push(op(REFUND, { id: '2002' }));
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).rejects.toMatchObject({ status: 422 });
});
test('fails closed on another network, upstream errors, malformed and incomplete responses', async () => {
  network = 'Public Global Stellar Network ; September 2015';
  await expect(readRefundTransaction(ORIGINAL)).rejects.toMatchObject({ status: 422 });
  network = PASS; originalMeta.operation_count = 2;
  await expect(readRefundTransaction(ORIGINAL)).rejects.toMatchObject({ status: 503 });
  (fetch as jest.Mock).mockResolvedValue(Response.json({}, { status: 503 }));
  await expect(readRefundTransaction(ORIGINAL)).rejects.toMatchObject({ status: 503 });
  (fetch as jest.Mock).mockResolvedValue(new Response('{'));
  await expect(readRefundTransaction(ORIGINAL)).rejects.toMatchObject({ status: 503 });
});
test('never follows a supplied pagination host or arbitrary path', async () => {
  const first = Array.from({ length: 200 }, (_, i) => op(ORIGINAL, { id: String(1000 + i) }));
  (fetch as jest.Mock).mockImplementation(async (url: string) => {
    if (url === 'http://localhost:3102') return Response.json({ network_passphrase: PASS });
    if (!url.includes('/operations')) return Response.json({ hash: ORIGINAL, successful: true, ledger: 1, operation_count: 201, memo_type: 'text', memo: MEMO, created_at: '2026-11-23' });
    return Response.json({ _embedded: { records: url.includes('cursor') ? [op(ORIGINAL, { id: '1200' })] : first }, _links: { next: { href: 'https://evil.test/other?cursor=1199' } } });
  });
  expect((await readRefundTransaction(ORIGINAL)).operations).toHaveLength(201);
  expect((fetch as jest.Mock).mock.calls.every(([url]) => String(url).startsWith('http://localhost:3102'))).toBe(true);
});
const OTHER = Keypair.random().publicKey();
test.each([
  [{ amount: '6' }, 'This transaction sent 6.00 XLM, not 5.00.'], [{ to: OTHER }, 'did not go to the original sending wallet'],
  [{ from: OTHER, source_account: OTHER }, 'was not sent from the account that received the payment'],
])('names the detail that differs %#', async (change, message) => {
  Object.assign(refundOps[0], change);
  const original = await originalRefundTransfer(order, ORIGINAL);
  await expect(verifyRefundTransfer(original, REFUND, new Prisma.Decimal(5))).rejects.toMatchObject({ status: 422, message: expect.stringContaining(message) });
});
