/** @jest-environment node */
import { createHmac } from 'node:crypto';
import { createQuote, gaianConfig, orderState, submitTestIdentity } from '../client';

const config = { endpoint: 'https://sandbox.gaian.network', apiKey: 'key', apiSecret: 'secret' };
const answer = (status: number, body: unknown) => { global.fetch = jest.fn(async () => ({ ok: status < 400, status, json: async () => body })) as unknown as typeof fetch; };
const sent = () => (global.fetch as jest.Mock).mock.calls[0];

test('needs both keys and Testnet, and only a loopback address can replace the sandbox', () => {
  const env = { GAIAN_API_KEY: 'key', GAIAN_API_SECRET: 'secret' };
  expect(gaianConfig(env)).toEqual(config);
  expect(gaianConfig({ GAIAN_API_KEY: 'key' })).toBeNull();
  expect(gaianConfig({ ...env, NEXT_PUBLIC_STELLAR_NETWORK: 'public' })).toBeNull();
  expect(gaianConfig({ ...env, GAIAN_TEST_ENDPOINT: 'https://evil.example' })?.endpoint).toBe(config.endpoint);
  expect(gaianConfig({ ...env, GAIAN_TEST_ENDPOINT: 'http://localhost:3107' })?.endpoint).toBe('http://localhost:3107');
});

test('signs the sorted body, keeping the padding, and reads the quote', async () => {
  const data = { quoteId: 'q', settlementAmount: '5.2315443', settlementBaseUsd: '5.0377834', settlementCurrency: 'USDC', chainId: 148, fiatAmount: 130000, fiatCurrency: 'VND', expiresAt: '2026-12-16T22:56:42.596Z', qrInfo: { bankName: 'Bank', beneficiaryName: 'A', accountNumber: '9704000000000018' } };
  answer(200, { success: true, data });
  await expect(createQuote(config, { qrString: 'c', amount: 130000, country: 'VN', userId: 'u', fromAddress: 'G' })).resolves.toEqual({
    quoteId: 'q', amount: '5.2315443', fee: '0.19', fiatAmount: 130000, fiatCurrency: 'VND', bankName: 'Bank', accountName: 'A', accountEnd: '0018', expiresAt: new Date(data.expiresAt),
  });
  const [url, init] = sent();
  const body = '{"amount":130000,"chainId":148,"country":"VN","fromAddress":"G","qrString":"c","settlementCurrency":"USDC","userId":"u"}';
  expect([url, init.body]).toEqual(['https://sandbox.gaian.network/api/v2/quote', body]);
  const signature = createHmac('sha256', 'secret').update(`keyPOST/api/v2/quote${body}${init.headers['X-Gaian-Timestamp']}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_');
  expect(init.headers['X-Gaian-Signature']).toBe(signature);
  expect(signature).toMatch(/=$/);
  expect(init.headers['X-Request-ID']).toMatch(/^[0-9a-f-]{36}$/);

  answer(200, { success: true, data: { ...data, fiatAmount: 1 } });
  await expect(createQuote(config, { qrString: 'c', amount: 130000, country: 'VN', userId: 'u', fromAddress: 'G' })).rejects.toThrow();
});

test('an identity already submitted is fine, any other refusal is not', async () => {
  answer(409, { success: false, error: { code: 'CONFLICT' } });
  await expect(submitTestIdentity(config, 'u')).resolves.toBeUndefined();
  answer(400, { success: false, error: { code: 'VALIDATION_FAILED' } });
  await expect(submitTestIdentity(config, 'u')).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
});

test.each([[0, 'awaiting'], [1, 'awaiting'], [4, 'working'], [99, 'working'], [10, 'completed'], [20, 'failed'], [22, 'failed']])('order status %s is %s', async (status, state) => {
  answer(200, { success: true, data: { status } });
  await expect(orderState(config, 'o')).resolves.toBe(state);
});
