/** @jest-environment node */
import { Account, Asset, Horizon, Keypair, Memo, Networks, NotFoundError, Operation, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { prepareCashOut, quoteCashOut, readCashOuts, sendCashOut } from '../cashOut';
import * as client from '../client';

jest.mock('@/lib/db/prisma', () => ({ prisma: { user: { findUnique: jest.fn() }, cashOutProfile: { findUnique: jest.fn(), upsert: jest.fn() }, cashOut: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() } } }));
jest.mock('@/lib/log', () => ({ logError: jest.fn() }));
jest.mock('../client', () => ({ ...jest.requireActual('../client'), createPerson: jest.fn(), createQuote: jest.fn(), marketStatus: jest.fn(), orderState: jest.fn(), placeOrder: jest.fn(), readCode: jest.fn(), reportPayment: jest.fn(), submitTestIdentity: jest.fn() }));

const m = (fn: unknown) => fn as jest.Mock;
const api = client as unknown as Record<string, jest.Mock>;
const db = prisma as unknown as Record<string, Record<string, jest.Mock>>;
const config = { endpoint: 'x', apiKey: 'k', apiSecret: 's' };
const NOW = new Date('2026-12-17T00:00:00Z');
const ISSUER = Keypair.random().publicKey(), DEPOSIT = Keypair.random().publicKey(), key = Keypair.random(), payer = key.publicKey();
const prepared = (amount = '5.2') => new TransactionBuilder(new Account(payer, '1'), { fee: '100', networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.payment({ destination: DEPOSIT, asset: new Asset('USDC', ISSUER), amount })).addMemo(Memo.text('memo')).setTimeout(180).build();
const tx = prepared(), hash = Buffer.from(tx.hash()).toString('hex');
const signed = (by = key) => { const copy = TransactionBuilder.fromXDR(tx.toXDR(), Networks.TESTNET) as Transaction; copy.sign(by); return copy.toXDR(); };
const row = (over = {}) => ({
  id: 'c1', userId: 'u1', status: 'QUOTED', payer, amount: new Prisma.Decimal('5.2'), fiatAmount: new Prisma.Decimal(130000), fiatCurrency: 'VND', bankName: 'Bank', accountEnd: '0018',
  quoteId: 'q1', orderId: null, txHash: null, expiresAt: new Date(NOW.getTime() + 120_000), createdAt: NOW, updatedAt: NOW, ...over,
});
const ordered = (over = {}) => row({ status: 'ORDERED', orderId: 'o1', txHash: hash, ...over });
const submit = jest.spyOn(Horizon.Server.prototype, 'submitTransaction');
const lookUp = jest.fn();
jest.spyOn(Horizon.Server.prototype, 'transactions').mockReturnValue({ transaction: () => ({ call: lookUp }) } as never);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.STELLAR_USDC_ISSUER = ISSUER; process.env.NEXTAUTH_URL = 'http://localhost:3000';
  db.user.findUnique.mockResolvedValue({ publicKey: payer, managedWallet: null });
  db.cashOutProfile.findUnique.mockResolvedValue({ providerId: 'p1' });
  db.cashOut.create.mockResolvedValue({ id: 'c1' });
  db.cashOut.updateMany.mockResolvedValue({ count: 1 });
  db.cashOut.update.mockImplementation(async ({ data }) => ordered(data));
  api.readCode.mockResolvedValue({ country: 'VN', amount: null });
  api.marketStatus.mockResolvedValue('APPROVED');
  api.createQuote.mockResolvedValue({ quoteId: 'q1', amount: '5.2', fee: '0.20', fiatAmount: 130000, fiatCurrency: 'VND', bankName: 'Bank', accountName: 'A', accountEnd: '0018', expiresAt: NOW });
  api.placeOrder.mockResolvedValue({ orderId: 'o1', transaction: tx.toXDR(), depositAddress: DEPOSIT, memo: 'memo' });
  m(submit).mockResolvedValue({ hash });
});
const quote = (over = {}) => quoteCashOut(config, 'u1', { code: '0002', amount: '130000', ...over });

describe('getting an offer', () => {
  it('quotes for the account\'s own wallet and keeps no bank code or name', async () => {
    await expect(quote()).resolves.toMatchObject({ id: 'c1', amount: '5.2', accountName: 'A' });
    expect(api.createQuote).toHaveBeenCalledWith(config, { qrString: '0002', amount: 130000, country: 'VN', userId: 'p1', fromAddress: payer });
    expect(JSON.stringify(db.cashOut.create.mock.calls[0])).not.toMatch(/0002|accountName/);
  });
  it('sets up the person once, with the made-up identity', async () => {
    db.cashOutProfile.findUnique.mockResolvedValue(null);
    db.cashOutProfile.upsert.mockResolvedValue({ providerId: 'p2' });
    api.createPerson.mockResolvedValue('p2');
    api.marketStatus.mockResolvedValueOnce('NOT_STARTED');
    await quote();
    expect(api.submitTestIdentity).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['no wallet', { publicKey: null, managedWallet: null }], ['a wallet SoroCart created', { publicKey: payer, managedWallet: { userId: 'u1' } }],
  ])('is refused with %s', async (_, user) => {
    db.user.findUnique.mockResolvedValue(user);
    await expect(quote()).rejects.toMatchObject({ status: 409 });
  });
  it.each([[{ amount: '0' }], [{ amount: '1.234' }], [{ amount: 5 }], [{ code: ' ' }]])('refuses %j', async (over) => {
    await expect(quote(over)).rejects.toMatchObject({ status: 400 });
    expect(api.createQuote).not.toHaveBeenCalled();
  });
  it('refuses another amount than the code fixes, and explains a refusal and an outage differently', async () => {
    api.readCode.mockResolvedValueOnce({ country: 'VN', amount: 5 });
    await expect(quote()).rejects.toThrow('exactly 5');
    api.readCode.mockRejectedValueOnce(new client.GaianError(400, 'QR_INVALID'));
    await expect(quote()).rejects.toMatchObject({ status: 400 });
    api.createQuote.mockRejectedValueOnce(new client.GaianError(null, null));
    await expect(quote()).rejects.toMatchObject({ status: 502 });
  });
});

describe('preparing the payment', () => {
  it('saves the order and its transaction before anyone signs', async () => {
    db.cashOut.findFirst.mockResolvedValue(row());
    await expect(prepareCashOut(config, 'u1', 'c1', NOW)).resolves.toMatchObject({ payer, amount: '5.2', transaction: tx.toXDR() });
    expect(db.cashOut.findFirst).toHaveBeenCalledWith({ where: { id: 'c1', userId: 'u1' } });
    expect(db.cashOut.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { orderId: 'o1', txHash: hash } });
  });
  it('refuses an offer that expired or was used', async () => {
    db.cashOut.findFirst.mockResolvedValue(row({ expiresAt: NOW }));
    await expect(prepareCashOut(config, 'u1', 'c1', NOW)).rejects.toMatchObject({ status: 409 });
    db.cashOut.findFirst.mockResolvedValue(row());
    db.cashOut.updateMany.mockResolvedValue({ count: 0 });
    await expect(prepareCashOut(config, 'u1', 'c1', NOW)).rejects.toMatchObject({ status: 409 });
    expect(api.placeOrder).not.toHaveBeenCalled();
  });
  it('hands out nothing when the payment is not the one quoted', async () => {
    db.cashOut.findFirst.mockResolvedValue(row());
    api.placeOrder.mockResolvedValue({ orderId: 'o1', transaction: prepared('50').toXDR(), depositAddress: DEPOSIT, memo: 'memo' });
    await expect(prepareCashOut(config, 'u1', 'c1', NOW)).rejects.toMatchObject({ status: 502 });
    expect(db.cashOut.update).not.toHaveBeenCalled();
  });
});

describe('sending it', () => {
  const send = (transaction = signed()) => sendCashOut(config, 'u1', { id: 'c1', transaction }, NOW);
  beforeEach(() => db.cashOut.findFirst.mockResolvedValue(ordered()));

  it('submits, reports and completes', async () => {
    api.orderState.mockResolvedValueOnce('awaiting').mockResolvedValueOnce('completed');
    api.reportPayment.mockResolvedValue(true);
    await expect(send()).resolves.toMatchObject({ state: 'paid', txHash: hash });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(api.reportPayment).toHaveBeenCalledWith(config, 'o1', hash);
  });
  it('refuses a signature by another key, and anything not prepared here', async () => {
    await expect(send(signed(Keypair.random()))).rejects.toMatchObject({ status: 400 });
    await expect(send(tx.toXDR())).rejects.toMatchObject({ status: 400 });
    await expect(send(prepared('9').toXDR())).rejects.toMatchObject({ status: 400 });
    expect(submit).not.toHaveBeenCalled();
  });
  it('never submits twice', async () => {
    db.cashOut.findFirst.mockResolvedValue(ordered({ status: 'PAID' }));
    await expect(send()).resolves.toMatchObject({ state: 'paid' });
    expect(submit).not.toHaveBeenCalled();
  });
  it('a refusal by the network means nothing was sent; a lost answer does not', async () => {
    m(submit).mockRejectedValueOnce({ response: { data: { extras: { result_codes: { transaction: 'tx_failed', operations: ['op_underfunded'] } } } } });
    await expect(send()).rejects.toThrow('does not have 5.2 USDC');
    expect(db.cashOut.update).toHaveBeenLastCalledWith({ where: { id: 'c1' }, data: { status: 'NOT_SENT' } });
    m(submit).mockRejectedValueOnce(new Error('timeout'));
    api.orderState.mockResolvedValue('completed');
    await expect(send()).resolves.toMatchObject({ state: 'paid' });
  });
});

describe('looking again later', () => {
  const look = async (over = {}, now = NOW) => { db.cashOut.findMany.mockResolvedValue([ordered({ status: 'SENT', ...over })]); return (await readCashOuts(config, 'u1', now))[0]; };
  const later = new Date(NOW.getTime() + 600_000);

  it('picks up a payout that has completed, and keeps the rest as it was when the service is down', async () => {
    api.orderState.mockResolvedValueOnce('completed');
    expect((await look()).state).toBe('paid');
    api.orderState.mockRejectedValueOnce(new client.GaianError(null, null));
    expect((await look()).state).toBe('sent');
  });
  it('says not sent only once the network is sure the payment never landed', async () => {
    lookUp.mockRejectedValueOnce(new NotFoundError('no', {} as never));
    expect(await look({}, later)).toMatchObject({ state: 'not-sent', txHash: null });
    lookUp.mockRejectedValueOnce(new Error('down'));
    api.orderState.mockResolvedValueOnce('working');
    expect((await look({}, later)).state).toBe('sent');
  });
  it('a payout that failed after the payment landed is shown as such', async () => {
    api.orderState.mockResolvedValueOnce('failed');
    lookUp.mockResolvedValue({ successful: true });
    expect(await look()).toMatchObject({ state: 'failed', txHash: hash });
  });
});
