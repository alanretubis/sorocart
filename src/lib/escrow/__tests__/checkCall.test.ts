/** @jest-environment node */
import * as sdk from '@stellar/stellar-sdk';
import { checkCall, type ExpectedCall } from '../checkCall';
import real from './testnetTransactions.json';

// Envelopes the service really prepared on Testnet, 2026-12-17.
const A = 'CCDGQRIKGFVV5A3OVOTJQFXKRSY35XOUFSP4UE47WUH2PZNHOMARLKLH';
const B = 'CDLTTJVYYXAPMNXDJWPW5LKCZCB76AKYIG76AFYUXST3UP7WAVGZXEKF';
const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const SHOPPER = 'GAPEAGPPXAMQ5K25PRZIP4M6NEKAKOYGRMWLLK7MUSLH2IIW7VLIEF4E';
const PLATFORM = 'GC22V7IML6CPEJK7LXE6EV2ATAFR2WV247B2N2YJB5TSGQMEFTZNZQ6B';
const RESOLVER = 'GBFBD2SLTPVNRENCCEVL3YU6FLRCSIO7FNVXBVWXPE3VK4HKMLGUCKRD';
const OTHER = 'GDTVVWEYO63ZDCYFCXZGN6X5UPCR53P5GPXQ7TWF2OTDYXAJZMXWE5UU';

const fund: ExpectedCall = { call: 'fund', signer: SHOPPER, contractId: A, usdcContract: USDC, amount: '1.5' };
const resolve: ExpectedCall = { call: 'resolve', signer: RESOLVER, contractId: B, to: SHOPPER, amount: '1.5' };

test.each<[keyof typeof real, ExpectedCall]>([
  ['fund', fund],
  ['approve', { call: 'approve', signer: SHOPPER, contractId: A }],
  ['release', { call: 'release', signer: PLATFORM, contractId: A }],
  ['dispute', { call: 'dispute', signer: PLATFORM, contractId: B }],
  ['resolve', resolve],
])('accepts the real %s transaction', (name, expected) => {
  expect(checkCall(sdk, real[name], expected).operations).toHaveLength(1);
});

test.each<[string, string, ExpectedCall]>([
  ['another amount', real.fund, { ...fund, amount: '1.4' }],
  ['another contract', real.fund, { ...fund, contractId: B }],
  ['another token', real.fund, { ...fund, usdcContract: B }],
  ['another signer', real.fund, { ...fund, signer: OTHER }],
  ['another call', real.release, { call: 'dispute', signer: PLATFORM, contractId: A }],
  ['a refund to someone else', real.resolve, { ...resolve, to: OTHER }],
  ['a refund of another amount', real.resolve, { ...resolve, amount: '1' }],
  ['something that is not a transaction', 'AAAA', fund],
])('refuses %s', (_, xdr, expected) => {
  expect(() => checkCall(sdk, xdr, expected)).toThrow('The payment service prepared an unexpected transaction.');
});

// A genuine call rebuilt with one thing changed.
function rebuilt(change: { fee?: string; extra?: boolean; memo?: boolean }): string {
  const tx = sdk.TransactionBuilder.fromXDR(real.approve, sdk.Networks.TESTNET) as sdk.Transaction;
  const builder = new sdk.TransactionBuilder(new sdk.Account(SHOPPER, '1'), { fee: change.fee ?? '100', networkPassphrase: sdk.Networks.TESTNET })
    .addOperation(sdk.xdr.Operation.fromXDR((tx.toEnvelope() as unknown as { v1: { tx: { operations: sdk.xdr.Operation[] } } }).v1.tx.operations[0].toXDR()));
  if (change.extra) builder.addOperation(sdk.Operation.payment({ destination: OTHER, asset: sdk.Asset.native(), amount: '5' }));
  return builder.setTimeout(60).build().toXDR();
}
const approve: ExpectedCall = { call: 'approve', signer: SHOPPER, contractId: A };

test('accepts the same call rebuilt', () => {
  expect(() => checkCall(sdk, rebuilt({}), approve)).not.toThrow();
});
test.each([['a second operation', { extra: true }], ['a fee above 1 XLM', { fee: '10000001' }]])('refuses %s', (_, change) => {
  expect(() => checkCall(sdk, rebuilt(change), approve)).toThrow('unexpected transaction');
});
