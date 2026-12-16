/** @jest-environment node */
import { createHmac } from 'node:crypto';
import { addUsdc, createWallet, FystackError, fystackConfig, readBalances, readWithdrawal, requestWithdrawal, stellarAddress, type FystackConfig } from '../fystack';

const KEYS = { FYSTACK_API_KEY: 'key-1', FYSTACK_API_SECRET: 'secret-1' };
const config: FystackConfig = { endpoint: 'https://api.enterprise-sandbox.fystack.io', apiKey: 'key-1', apiSecret: 'secret-1' };
const ADDRESS = 'GDXC4ZR3VEYIE2YFGBQKNZXOTM3K6PNG7XIACPES6LDZMPHIXONC3LDT';
const originalFetch = global.fetch;
const fetchMock = jest.fn();
const answer = (data: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: status < 400, message: 'm', code: 0, data }), { status }));
beforeEach(() => { fetchMock.mockReset(); global.fetch = fetchMock; jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000); });
afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

test('is off until both keys are set', () => {
  expect(fystackConfig({})).toBeNull();
  expect(fystackConfig({ FYSTACK_API_KEY: 'key-1' })).toBeNull();
  expect(fystackConfig(KEYS)).toEqual(config);
});

test('is off on any network but Testnet', () => {
  expect(fystackConfig({ ...KEYS, STELLAR_NETWORK: 'public' })).toBeNull();
  expect(fystackConfig({ ...KEYS, NEXT_PUBLIC_STELLAR_NETWORK: 'public' })).toBeNull();
  expect(fystackConfig({ ...KEYS, STELLAR_NETWORK: 'testnet' })).toEqual(config);
});

test('only a loopback address can stand in for the service', () => {
  expect(fystackConfig({ ...KEYS, FYSTACK_TEST_ENDPOINT: 'http://127.0.0.1:4010' })?.endpoint).toBe('http://127.0.0.1:4010');
  expect(fystackConfig({ ...KEYS, FYSTACK_TEST_ENDPOINT: 'https://evil.example' })?.endpoint).toBe(config.endpoint);
});

test('creates a hidden wallet, with the request signed over its exact body', async () => {
  answer({ wallet_id: 'w1' });
  expect(await createWallet(config, 'SoroCart acc_1')).toBe('w1');
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://api.enterprise-sandbox.fystack.io/api/v1/wallets');
  // The service refuses other characters in a name.
  expect(JSON.parse(init.body)).toEqual({ name: 'SoroCart acc_1', wallet_type: 'standard', wallet_purpose: 'user' });
  const canonical = `method=POST&path=/api/v1/wallets&timestamp=1700000000&body=${init.body}`;
  expect(init.headers['ACCESS-SIGN']).toBe(Buffer.from(createHmac('sha256', 'secret-1').update(canonical).digest('hex')).toString('base64'));
  expect(init.headers['ACCESS-API-KEY']).toBe('key-1');
  expect(init.headers['ACCESS-TIMESTAMP']).toBe('1700000000');
});

test('reads the Stellar address, signing the path without its query', async () => {
  answer({ address: ADDRESS });
  expect(await stellarAddress(config, 'w1')).toBe(ADDRESS);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toContain('/wallets/w1/deposit-address?asset_id=c3f7a0b2-4d8e-4f26-8b3c-9e5d2f7a1b66&address_type=stellar');
  const canonical = 'method=GET&path=/api/v1/wallets/w1/deposit-address&timestamp=1700000000&body=';
  expect(init.headers['ACCESS-SIGN']).toBe(Buffer.from(createHmac('sha256', 'secret-1').update(canonical).digest('hex')).toString('base64'));
});

test('refuses an address that is not a Stellar account', async () => {
  answer({ address: '0xabc' });
  await expect(stellarAddress(config, 'w1')).rejects.toThrow(FystackError);
});

test('adds USDC to a wallet', async () => {
  answer({ id: 'a1' });
  await addUsdc(config, 'w1');
  expect(fetchMock.mock.calls[0][0]).toMatch(/\/wallets\/w1\/asset\/e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b$/);
  expect(fetchMock.mock.calls[0][1].method).toBe('PUT');
});

test('reads what can be withdrawn in XLM and USDC, and leaves out other assets', async () => {
  answer([
    { asset_id: 'c3f7a0b2-4d8e-4f26-8b3c-9e5d2f7a1b66', symbol: 'XLM', balance: '10', available_balance: '8.5' },
    { asset_id: 'other', symbol: 'USDC', balance: '99', available_balance: '99' },
  ]);
  expect(await readBalances(config, 'w1')).toEqual({ XLM: '8.5', USDC: '0' });
});

test('asks for a withdrawal under our own id, so a retry cannot pay twice', async () => {
  answer({ auto_approved: false, withdrawal: { id: 'x1', status: 'PENDING_APPROVAL' } });
  expect(await requestWithdrawal(config, 'w1', { id: 'our-id', assetCode: 'USDC', amount: '2.5', destination: ADDRESS })).toEqual({ id: 'x1', status: 'PENDING_APPROVAL', txHash: null });
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toMatch(/\/wallets\/w1\/request-withdrawal$/);
  expect(init.headers['X-Idempotency-Key']).toBe('our-id');
  expect(JSON.parse(init.body)).toEqual({ asset_id: 'e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b', amount: '2.5', recipient_address: ADDRESS });
});

test('reads a finished withdrawal with its transaction', async () => {
  answer({ id: 'x1', status: 'SUCCESS', transaction: { tx_hash: 'ab'.repeat(32) } });
  expect(await readWithdrawal(config, 'w1', 'x1')).toEqual({ id: 'x1', status: 'SUCCESS', txHash: 'ab'.repeat(32) });
});

test.each([[400, false], [403, false], [409, true], [429, true], [503, true]])('a %s answer says whether the outcome is unknown: %s', async (status, unknown) => {
  answer(null, status);
  const error = await requestWithdrawal(config, 'w1', { id: 'o', assetCode: 'XLM', amount: '1', destination: ADDRESS }).catch((e) => e);
  expect(error).toBeInstanceOf(FystackError);
  expect(error.status).toBe(status);
  expect(error.retry).toBe(unknown);
  expect(String(error.message)).not.toContain('secret-1');
});

test('no answer also leaves the outcome unknown', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
  const error = await createWallet(config, 'n').catch((e) => e);
  expect(error).toBeInstanceOf(FystackError);
  expect(error.retry).toBe(true);
});
