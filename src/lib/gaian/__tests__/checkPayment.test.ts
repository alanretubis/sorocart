/** @jest-environment node */
import * as sdk from '@stellar/stellar-sdk';
import { checkPayment } from '../checkPayment';
import real from './testnetOrder.json';

// The payment Gaian's sandbox really prepared, on 2026-12-16.
const { transaction, ...order } = real;
const expected = { ...order, usdcIssuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5', networkPassphrase: sdk.Networks.TESTNET };
const OTHER = sdk.Keypair.random().publicKey();

test('accepts the real payment, with or without the details only the server knows', () => {
  expect(checkPayment(sdk, transaction, expected).operations).toHaveLength(1);
  expect(() => checkPayment(sdk, transaction, { ...expected, depositAddress: undefined, memo: undefined })).not.toThrow();
});

test.each([
  ['another amount', { amount: '5' }], ['another payer', { payer: OTHER }], ['another USDC', { usdcIssuer: OTHER }],
  ['another receiver', { depositAddress: OTHER }], ['another memo', { memo: 'x' }],
])('refuses %s', (_, change) => {
  expect(() => checkPayment(sdk, transaction, { ...expected, ...change })).toThrow('unexpected payment');
});

test.each([['a second operation', { extra: true }], ['no memo', { memo: false }], ['a fee above 1 XLM', { fee: '10000001' }]])('refuses %s', (_, change: { extra?: boolean; memo?: boolean; fee?: string }) => {
  const asset = new sdk.Asset('USDC', expected.usdcIssuer);
  const builder = new sdk.TransactionBuilder(new sdk.Account(order.payer, '1'), { fee: change.fee ?? '100', networkPassphrase: sdk.Networks.TESTNET })
    .addOperation(sdk.Operation.payment({ destination: order.depositAddress, asset, amount: order.amount }));
  if (change.extra) builder.addOperation(sdk.Operation.payment({ destination: OTHER, asset: sdk.Asset.native(), amount: '1' }));
  if (change.memo !== false) builder.addMemo(sdk.Memo.text(order.memo));
  expect(() => checkPayment(sdk, builder.setTimeout(60).build().toXDR(), expected)).toThrow('unexpected payment');
});

test('refuses what is not a transaction', () => { expect(() => checkPayment(sdk, 'nope', expected)).toThrow('unexpected payment'); });
