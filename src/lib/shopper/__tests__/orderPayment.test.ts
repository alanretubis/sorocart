/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { settleStoreOrders } from '@/lib/stellar/settle';
import { getOrderPayment } from '@/lib/shopper/orderPayment';

jest.mock('@/lib/db/prisma', () => ({ prisma: { order: { findFirst: jest.fn() }, store: { findUnique: jest.fn() } } }));
jest.mock('@/lib/stellar/settle', () => ({ settleStoreOrders: jest.fn() }));

const OWNER = Keypair.random().publicKey();
const CUSTOM = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();
const row = (over: Record<string, unknown> = {}) => ({
  number: 3, assetCode: 'XLM', total: new Prisma.Decimal('12.5'), paymentMemo: 'SC-ABC234DEFG', paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row());
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: null, user: { publicKey: OWNER } });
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

test('a USDC order carries the configured issuer, and the store payment address wins', async () => {
  (prisma.order.findFirst as jest.Mock).mockResolvedValue(row({ assetCode: 'USDC' }));
  (prisma.store.findUnique as jest.Mock).mockResolvedValue({ paymentAddress: CUSTOM, user: { publicKey: OWNER } });
  const p = await getOrderPayment('acc', 'st', 3);
  expect(p).toMatchObject({ payable: true, destination: CUSTOM, usdcIssuer: ISSUER });
  expect(parse(p!.uri!)).toMatchObject({ asset_code: 'USDC', asset_issuer: ISSUER });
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
