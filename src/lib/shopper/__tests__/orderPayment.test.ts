/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { confirmOrderPayment, getOrderPayment } from '@/lib/shopper/orderPayment';
import { settleOrderWithTransaction } from '@/lib/stellar/verifyTransaction';

jest.mock('@/lib/db/prisma', () => ({ prisma: { order: { findFirst: jest.fn() }, store: { findUnique: jest.fn() } } }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchAccountStatus: jest.fn() }));
jest.mock('@/lib/stellar/settle', () => ({ settleStoreOrders: jest.fn() }));
jest.mock('@/lib/stellar/verifyTransaction', () => ({ settleOrderWithTransaction: jest.fn() }));

const OWNER = Keypair.random().publicKey();
const CUSTOM = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();
const row = (over: Record<string, unknown> = {}) => ({
  number: 3, status: 'PENDING', assetCode: 'XLM', total: new Prisma.Decimal('12.5'), paymentMemo: 'SC-ABC234DEFG', paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row());
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: OWNER } });
  delete process.env.STELLAR_HORIZON_URL;
});
const parse = (uri: string) => Object.fromEntries(new URL(uri.replace('web+stellar:', 'https://x/')).searchParams);

test('an unpaid XLM order is payable, with the owner wallet as destination and an XLM link', async () => {
  const p = await getOrderPayment('acc', 'st', 3);
  expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { storeId: 'st', accountId: 'acc', number: 3 } }));
  expect(p).toMatchObject({
    payable: true, paymentStatus: 'UNPAID', assetCode: 'XLM', amount: '12.50', destination: OWNER, memo: 'SC-ABC234DEFG',
    network: 'testnet', networkPassphrase: 'Test SDF Network ; September 2015', usdcIssuer: null, paidAt: null, txHash: null,
  });
  expect(parse(p!.uri!)).toMatchObject({ destination: OWNER, amount: '12.50', memo: 'SC-ABC234DEFG' });
  expect(parse(p!.uri!).asset_code).toBeUndefined();
});

test('carries the extra payments of a paid order (none by default), and reads them from the row', async () => {
  expect((await getOrderPayment('acc', 'st', 3))!.extraTxHashes).toEqual([]);
  expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ extraTxHashes: true }) }));
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ paymentStatus: 'PAID', paidAt: new Date(), paidTxHash: 'h', extraTxHashes: ['e1', 'e2'] }));
  expect((await getOrderPayment('acc', 'st', 3))!.extraTxHashes).toEqual(['e1', 'e2']);
});

test('a USDC order carries the configured issuer, and the store payment address wins', async () => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ assetCode: 'USDC' }));
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: CUSTOM, user: { publicKey: OWNER } });
  const p = await getOrderPayment('acc', 'st', 3);
  expect(p).toMatchObject({ payable: true, destination: CUSTOM, usdcIssuer: ISSUER });
  expect(parse(p!.uri!)).toMatchObject({ asset_code: 'USDC', asset_issuer: ISSUER });
});

test.each([
  { assetCode: 'XLM', account: { exists: false, usdcTrustline: null }, receivingIssue: 'inactive' },
  { assetCode: 'USDC', account: { exists: true, usdcTrustline: false }, receivingIssue: 'missing-usdc-trustline' },
])('withholds $assetCode payment details when Testnet confirms the receiving wallet is unready', async ({ assetCode, account, receivingIssue }) => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ assetCode }));
  jest.mocked(fetchAccountStatus).mockResolvedValue(account);
  expect(await getOrderPayment('acc', 'st', 3)).toMatchObject({
    payable: false, receivingIssue, destination: null, memo: null, uri: null,
  });
  expect(fetchAccountStatus).toHaveBeenCalledWith(OWNER);
});

test('XLM payments stay available if the receiving account lacks a USDC trustline', async () => {
  jest.mocked(fetchAccountStatus).mockResolvedValue({ exists: true, usdcTrustline: false });
  expect(await getOrderPayment('acc', 'st', 3)).toMatchObject({ payable: true, destination: OWNER });
});

test('a transient account lookup failure does not report the receiving wallet as inactive', async () => {
  jest.mocked(fetchAccountStatus).mockResolvedValue(null);
  const payment = await getOrderPayment('acc', 'st', 3);
  expect(payment).toMatchObject({ payable: true, destination: OWNER });
  expect(payment?.receivingIssue).toBeUndefined();
});

test('a cancelled order still checks for incoming payments without looking up receiving readiness', async () => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ status: 'CANCELLED' }));
  await getOrderPayment('acc', 'st', 3);
  expect(settleStoreOrders).toHaveBeenCalledWith('st');
  expect(fetchAccountStatus).not.toHaveBeenCalled();
});

test('settles first when unpaid and payable, and shows the paid result', async () => {
  (prisma.order.findFirst as jest.Mock)
    .mockResolvedValueOnce(row())
    .mockResolvedValueOnce(row({ paymentStatus: 'PAID', paidAt: new Date('2026-11-17T02:00:00Z'), paidTxHash: 'abc123' }));
  const p = await getOrderPayment('acc', 'st', 3);
  expect(settleStoreOrders).toHaveBeenCalledWith('st');
  expect(p).toMatchObject({ paymentStatus: 'PAID', paidAt: '2026-11-17T02:00:00.000Z', txHash: 'abc123' });
});

test('does not settle an order that is already paid or not payable', async () => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ paymentStatus: 'PAID', paidAt: new Date(), paidTxHash: 'h' }));
  await getOrderPayment('acc', 'st', 3);
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ paymentMemo: null }));
  await getOrderPayment('acc', 'st', 3);
  expect(settleStoreOrders).not.toHaveBeenCalled();
  expect(fetchAccountStatus).not.toHaveBeenCalled();
});

test.each([
  ['another asset code', { assetCode: 'EURC' }, {}],
  ['no memo (an older order)', { paymentMemo: null }, {}],
  ['USDC with no configured issuer', { assetCode: 'USDC' }, { STELLAR_USDC_ISSUER: '' }],
  ['payments disabled (not testnet)', {}, { NEXT_PUBLIC_STELLAR_NETWORK: 'mainnet' }],
])('is not payable for %s, and hides the address and memo', async (_n, orderOver, envOver) => {
  Object.assign(process.env, envOver);
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row(orderOver));
  const p = await getOrderPayment('acc', 'st', 3);
  expect(p).toMatchObject({ payable: false, destination: null, memo: null, uri: null });
});

test('null for another account, another store or an unknown number, without settling', async () => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(null);
  expect(await getOrderPayment('acc', 'st', 3)).toBeNull();
  expect(await getOrderPayment('acc', 'st', 0)).toBeNull();
  expect(await getOrderPayment('acc', 'st', 1.5)).toBeNull();
  expect(settleStoreOrders).not.toHaveBeenCalled();
});

test('a payable order tells the browser which Horizon to use; an unpayable one does not', async () => {
  expect((await getOrderPayment('acc', 'st', 3))?.horizonUrl).toBe('https://horizon-testnet.stellar.org');
  process.env.STELLAR_HORIZON_URL = 'http://localhost:3102';
  expect((await getOrderPayment('acc', 'st', 3))?.horizonUrl).toBe('http://localhost:3102');
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ assetCode: 'EURC' }));
  expect((await getOrderPayment('acc', 'st', 3))?.horizonUrl).toBeNull();
});

describe('confirmOrderPayment', () => {
  const HASH = 'ef'.repeat(32);
  test("checks the transaction against the shopper's own order, then returns the fresh view", async () => {
    (prisma.order.findFirst as jest.Mock)
      .mockResolvedValueOnce({ id: 'o1' })
      .mockResolvedValue(row({ paymentStatus: 'PAID', paidAt: new Date('2026-11-18T02:00:00Z'), paidTxHash: HASH }));
    const p = await confirmOrderPayment('acc', 'st', 3, HASH);
    expect((prisma.order.findFirst as jest.Mock).mock.calls[0][0]).toMatchObject({ where: { storeId: 'st', accountId: 'acc', number: 3 } });
    expect(settleOrderWithTransaction).toHaveBeenCalledWith('o1', 'st', HASH);
    expect(p).toMatchObject({ paymentStatus: 'PAID', txHash: HASH });
  });
  test("another shopper's order (or an unknown one) is null and nothing is checked", async () => {
    (prisma.order.findFirst as jest.Mock).mockResolvedValue(null);
    expect(await confirmOrderPayment('acc', 'st', 3, HASH)).toBeNull();
    expect(await confirmOrderPayment('acc', 'st', 0, HASH)).toBeNull();
    expect(settleOrderWithTransaction).not.toHaveBeenCalled();
  });
});

test('a store with no saved address whose account has no wallet is not payable and gives no payment details', async () => {
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: null } });
  const p = await getOrderPayment('acc', 'st', 3);
  expect(p).toMatchObject({ payable: false, destination: null, memo: null, uri: null, horizonUrl: null });
  expect(fetchAccountStatus).not.toHaveBeenCalled();
});
