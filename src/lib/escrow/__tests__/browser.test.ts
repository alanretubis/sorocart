/** @jest-environment node */
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';
import { connectWallet, WalletError } from '@/lib/stellar/wallets';
import { acceptDelivery, payIntoHolding } from '../browser';
import real from './testnetTransactions.json';

jest.mock('@/lib/stellar/wallets', () => ({ ...jest.requireActual('@/lib/stellar/wallets'), connectWallet: jest.fn() }));

const CONTRACT = 'CCDGQRIKGFVV5A3OVOTJQFXKRSY35XOUFSP4UE47WUH2PZNHOMARLKLH';
const SHOPPER = 'GAPEAGPPXAMQ5K25PRZIP4M6NEKAKOYGRMWLLK7MUSLH2IIW7VLIEF4E';
const OTHER = 'GDTVVWEYO63ZDCYFCXZGN6X5UPCR53P5GPXQ7TWF2OTDYXAJZMXWE5UU';
const payment = {
  amount: '1.50', assetCode: 'USDC', networkPassphrase: 'Test SDF Network ; September 2015', usdcIssuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  held: { state: 'HELD', contractId: CONTRACT, releaseAfter: null, payoutTxHash: null },
} as unknown as OrderPaymentView;
const done = { paymentStatus: 'PAID' };

const sign = jest.fn();
let answers: object[];
const sent = () => (global.fetch as jest.Mock).mock.calls.map(([, init]) => JSON.parse(init.body));
beforeEach(() => {
  sign.mockReset().mockImplementation(async (xdr: string) => xdr);
  (connectWallet as jest.Mock).mockReset().mockResolvedValue({ address: SHOPPER, signTransaction: sign });
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => answers.shift() })) as unknown as typeof fetch;
});
const pay = () => payIntoHolding('shop', '1', payment, 'Varial');
const accept = () => acceptDelivery('shop', '1', payment, 'Varial');
const prepared = (transaction: string, over = {}) => ({ prepared: { transaction, contractId: CONTRACT, amount: '1.50', signer: SHOPPER, ...over } });

test('paying signs the prepared transaction and sends it back', async () => {
  answers = [prepared(real.fund), { payment: done }];
  await expect(pay()).resolves.toEqual(done);
  expect(sent()).toEqual([{ store: 'shop', action: 'prepare-payment', address: SHOPPER }, { store: 'shop', action: 'pay', transaction: real.fund }]);
});

test('accepting signs the approval of this order', async () => {
  answers = [prepared(real.approve), { payment: done }];
  await expect(accept()).resolves.toEqual(done);
  expect(sent()[1]).toEqual({ store: 'shop', action: 'accept', transaction: real.approve });
});

test('the wallet is never opened for an amount other than the one on the page', async () => {
  answers = [prepared(real.fund, { amount: '2.00' })];
  await expect(payIntoHolding('shop', '1', { ...payment, amount: '1.00' }, 'Varial')).rejects.toThrow('unexpected transaction. Nothing was sent.');
  expect(sign).not.toHaveBeenCalled();
});

test("the wallet is never opened to accept another order's contract", async () => {
  answers = [prepared(real.approve, { contractId: 'CDLTTJVYYXAPMNXDJWPW5LKCZCB76AKYIG76AFYUXST3UP7WAVGZXEKF' })];
  await expect(accept()).rejects.toThrow('unexpected transaction');
  expect(sign).not.toHaveBeenCalled();
});

test('only the wallet that paid can accept', async () => {
  answers = [prepared(real.approve, { signer: OTHER })];
  await expect(accept()).rejects.toThrow('Use the wallet you paid with: GDTV…E5UU.');
  expect(sign).not.toHaveBeenCalled();
});

test('a transaction the wallet swapped is not sent', async () => {
  sign.mockResolvedValue(real.approve);
  answers = [prepared(real.fund)];
  await expect(pay()).rejects.toThrow('Nothing was sent.');
  expect(sent()).toHaveLength(1);
});

test('an acceptance already on the network needs no signature', async () => {
  answers = [{ prepared: null }];
  await expect(accept()).resolves.toBeNull();
  expect(sign).not.toHaveBeenCalled();
});

test('cancelling in the wallet, and a missing wallet, are explained', async () => {
  sign.mockRejectedValue(new WalletError('cancelled'));
  answers = [prepared(real.fund)];
  await expect(pay()).rejects.toMatchObject({ message: 'You cancelled in Varial. Nothing was sent.', notInstalled: false });
  (connectWallet as jest.Mock).mockRejectedValue(new WalletError('not-installed'));
  await expect(pay()).rejects.toMatchObject({ message: "Varial isn't installed.", notInstalled: true });
});

test('a lost answer does not claim that nothing was sent', async () => {
  answers = [prepared(real.fund)];
  (global.fetch as jest.Mock).mockImplementationOnce(async () => ({ ok: true, json: async () => answers.shift() })).mockRejectedValueOnce(new Error('offline'));
  await expect(pay()).rejects.toThrow("We couldn't confirm that. Reload the page");
});
