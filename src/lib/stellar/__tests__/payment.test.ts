/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { Prisma } from '@prisma/client';
import { buildPaymentUri, HorizonPayment, newPaymentMemo, PayableAsset, payableAsset, paymentSettles } from '@/lib/stellar/payment';

const ISSUER = Keypair.random().publicKey();
const OTHER_ISSUER = Keypair.random().publicKey();
const DEST = Keypair.random().publicKey();
const dec = (v: string) => new Prisma.Decimal(v);

describe('newPaymentMemo', () => {
  test('has the SC- prefix, 10 characters from the safe alphabet, and fits a text memo', () => {
    for (let i = 0; i < 200; i++) {
      const memo = newPaymentMemo();
      expect(memo).toMatch(/^SC-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
      expect(Buffer.byteLength(memo)).toBeLessThanOrEqual(28);
    }
  });
  test('is unique over 1,000 draws', () => {
    expect(new Set(Array.from({ length: 1000 }, newPaymentMemo)).size).toBe(1000);
  });
});

describe('payableAsset', () => {
  test.each([['XLM', 'XLM'], ['xlm', 'XLM'], [' USDC ', 'USDC'], ['Usdc', 'USDC']])('maps %p to %p', (input, expected) => {
    expect(payableAsset(input)).toBe(expected);
  });
  test.each([['EURC'], [''], ['XLMX'], ['US DC'], ['USD']])('rejects %p', (input) => {
    expect(payableAsset(input)).toBeNull();
  });
});

describe('buildPaymentUri', () => {
  const parse = (uri: string) => { const u = new URL(uri.replace('web+stellar:', 'https://x/')); return { path: u.pathname, p: u.searchParams }; };
  test('an XLM link has the destination, amount, text memo and Testnet passphrase, and no asset', () => {
    const uri = buildPaymentUri({ destination: DEST, amount: '12.50', memo: 'SC-ABC234DEFG', asset: 'XLM', usdcIssuer: null });
    expect(uri.startsWith('web+stellar:pay?')).toBe(true);
    const { p } = parse(uri);
    expect(Object.fromEntries(p)).toEqual({
      destination: DEST, amount: '12.50', memo: 'SC-ABC234DEFG', memo_type: 'MEMO_TEXT', network_passphrase: 'Test SDF Network ; September 2015',
    });
  });
  test('a USDC link carries the asset code and the configured issuer', () => {
    const { p } = parse(buildPaymentUri({ destination: DEST, amount: '5.00', memo: 'SC-ABC234DEFG', asset: 'USDC', usdcIssuer: ISSUER }));
    expect(p.get('asset_code')).toBe('USDC');
    expect(p.get('asset_issuer')).toBe(ISSUER);
  });
  test('USDC without an issuer is refused', () => {
    expect(() => buildPaymentUri({ destination: DEST, amount: '5.00', memo: 'SC-X', asset: 'USDC', usdcIssuer: null })).toThrow();
  });
});

describe('paymentSettles', () => {
  const order: { paymentMemo: string; total: Prisma.Decimal; asset: PayableAsset } = { paymentMemo: 'SC-ABC234DEFG', total: dec('10'), asset: 'XLM' };
  const ctx = { destination: DEST, usdcIssuer: ISSUER };
  const pay = (over: Partial<HorizonPayment> = {}): HorizonPayment => ({
    transactionHash: 'h1', transactionSuccessful: true, createdAt: '2026-11-17T00:00:00Z', type: 'payment', to: DEST,
    asset: { native: true }, amount: '10.0000000', memoType: 'text', memo: 'SC-ABC234DEFG', ...over,
  });
  const settles = (p: HorizonPayment, o = order) => paymentSettles(p, o, ctx);

  test('settles an exact native payment, even with trailing zeros in the amount', () => {
    expect(settles(pay())).toBe(true);
    expect(settles(pay({ amount: '10' }))).toBe(true);
  });
  test('an overpayment settles and a payment 0.0000001 short does not', () => {
    expect(settles(pay({ amount: '1000.0000000' }))).toBe(true);
    expect(settles(pay({ amount: '9.9999999' }))).toBe(false);
    expect(settles(pay({ amount: '0' }))).toBe(false);
  });
  test('amounts with 7 decimals compare exactly', () => {
    expect(paymentSettles(pay({ amount: '0.1000001' }), { ...order, total: dec('0.1000001') }, ctx)).toBe(true);
    expect(paymentSettles(pay({ amount: '0.1000000' }), { ...order, total: dec('0.1000001') }, ctx)).toBe(false);
  });
  test('a credit asset coded XLM never matches an XLM order', () => {
    expect(settles(pay({ asset: { native: false, code: 'XLM', issuer: ISSUER } }))).toBe(false);
  });
  test('a USDC order needs code and the configured issuer', () => {
    const usdc = { ...order, asset: 'USDC' as PayableAsset };
    expect(settles(pay({ asset: { native: false, code: 'USDC', issuer: ISSUER } }), usdc)).toBe(true);
    expect(settles(pay({ asset: { native: false, code: 'USDC', issuer: OTHER_ISSUER } }), usdc)).toBe(false);
    expect(settles(pay({ asset: { native: false, code: 'EURC', issuer: ISSUER } }), usdc)).toBe(false);
    expect(settles(pay({ asset: { native: true } }), usdc)).toBe(false);
  });
  test('a USDC order cannot settle when no issuer is configured', () => {
    const usdc = { ...order, asset: 'USDC' as PayableAsset };
    expect(paymentSettles(pay({ asset: { native: false, code: 'USDC', issuer: ISSUER } }), usdc, { destination: DEST, usdcIssuer: null })).toBe(false);
  });
  test('a payment to another address does not settle', () => {
    expect(settles(pay({ to: Keypair.random().publicKey() }))).toBe(false);
  });
  test('a failed transaction does not settle', () => {
    expect(settles(pay({ transactionSuccessful: false }))).toBe(false);
  });
  test.each([['id'], ['hash'], ['return'], [null]])('memo type %p does not settle', (memoType) => {
    expect(settles(pay({ memoType }))).toBe(false);
  });
  test.each([['sc-abc234defg'], [' SC-ABC234DEFG'], ['SC-ABC234DEFG '], ['SC-ABC234DEFH'], [null], ['']])('memo %p does not settle', (memo) => {
    expect(settles(pay({ memo }))).toBe(false);
  });
  test('a path payment that delivers the right asset and amount settles, and one that delivers another asset does not', () => {
    expect(settles(pay({ type: 'path_payment_strict_receive' }))).toBe(true);
    expect(settles(pay({ type: 'path_payment_strict_send' }))).toBe(true);
    expect(settles(pay({ type: 'path_payment_strict_send', asset: { native: false, code: 'USDC', issuer: ISSUER } }))).toBe(false);
  });
  test('an order with no memo can never settle', () => {
    expect(paymentSettles(pay({ memo: '' }), { ...order, paymentMemo: '' }, ctx)).toBe(false);
  });
});
