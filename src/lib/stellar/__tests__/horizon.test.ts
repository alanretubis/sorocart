/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { fetchAccountStatus, fetchRecentPayments, fetchTransactionPayments } from '@/lib/stellar/horizon';

const ADDR = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();
const BASE = 'https://horizon-testnet.stellar.org';

beforeEach(() => {
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', STELLAR_USDC_ISSUER: ISSUER });
  delete process.env.STELLAR_HORIZON_URL;
});

const record = (over: Record<string, unknown> = {}, tx: Record<string, unknown> | null = {}) => ({
  id: '1', type: 'payment', created_at: '2026-11-17T00:00:00Z', transaction_hash: 'h1', transaction_successful: true,
  to: ADDR, asset_type: 'native', amount: '10.0000000',
  ...(tx === null ? {} : { transaction: { hash: 'h1', successful: true, memo_type: 'text', memo: 'SC-ABC234DEFG', created_at: '2026-11-17T00:00:00Z', ...tx } }),
  ...over,
});
const page = (records: unknown[], next?: string) => ({ ok: true, status: 200, json: async () => ({ _embedded: { records }, _links: next ? { next: { href: next } } : {} }) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });
const url = (n: number) => new URL(String(fetchMock.mock.calls[n][0]));

describe('fetchRecentPayments', () => {
  test('requests the payments with the documented query and normalizes a native payment', async () => {
    fetchMock.mockResolvedValueOnce(page([record()]));
    const out = await fetchRecentPayments(ADDR, { sinceMs: 0 });
    expect(url(0).origin + url(0).pathname).toBe(`${BASE}/accounts/${ADDR}/payments`);
    expect(Object.fromEntries(url(0).searchParams)).toEqual({ order: 'desc', limit: '200', include_failed: 'false', join: 'transactions' });
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: expect.anything() });
    expect(out).toEqual([{
      transactionHash: 'h1', transactionSuccessful: true, createdAt: '2026-11-17T00:00:00Z', type: 'payment', to: ADDR,
      asset: { native: true }, amount: '10.0000000', memoType: 'text', memo: 'SC-ABC234DEFG',
    }]);
  });
  test('normalizes a credit asset and a path payment (amount received)', async () => {
    fetchMock.mockResolvedValueOnce(page([
      record({ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: ISSUER, amount: '5.0000000' }),
      record({ type: 'path_payment_strict_send', amount: '7.0000000', source_amount: '99.0000000', transaction_hash: 'h2' }, { hash: 'h2' }),
    ]));
    const out = await fetchRecentPayments(ADDR, { sinceMs: 0 });
    expect(out[0]).toMatchObject({ asset: { native: false, code: 'USDC', issuer: ISSUER }, amount: '5.0000000' });
    expect(out[1]).toMatchObject({ type: 'path_payment_strict_send', amount: '7.0000000', transactionHash: 'h2' });
  });
  test('skips other operation types, malformed records and records without a joined transaction', async () => {
    fetchMock.mockResolvedValueOnce(page([
      record({ type: 'create_account' }), record({ amount: undefined }), record({ to: undefined }), record({}, null), 'garbage', null,
      record({ asset_type: 'credit_alphanum4' }), record(),
    ]));
    expect(await fetchRecentPayments(ADDR, { sinceMs: 0 })).toHaveLength(1);
  });
  test('a memo that is not text keeps its type for the matcher to reject', async () => {
    fetchMock.mockResolvedValueOnce(page([record({}, { memo_type: 'id', memo: '123' }), record({}, { memo_type: 'none', memo: undefined })]));
    const out = await fetchRecentPayments(ADDR, { sinceMs: 0 });
    expect(out.map((p) => [p.memoType, p.memo])).toEqual([['id', '123'], ['none', null]]);
  });
  test('follows next pages up to 3 and stops at an empty page', async () => {
    fetchMock.mockResolvedValueOnce(page([record()], `${BASE}/accounts/${ADDR}/payments?cursor=a`))
      .mockResolvedValueOnce(page([record()], `${BASE}/accounts/${ADDR}/payments?cursor=b`))
      .mockResolvedValueOnce(page([record()], `${BASE}/accounts/${ADDR}/payments?cursor=c`))
      .mockResolvedValue(page([record()]));
    expect(await fetchRecentPayments(ADDR, { sinceMs: 0 })).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fetchMock.mockReset().mockResolvedValueOnce(page([record()], `${BASE}/next`)).mockResolvedValueOnce(page([]));
    expect(await fetchRecentPayments(ADDR, { sinceMs: 0 })).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  test('stops once a page reaches payments older than sinceMs', async () => {
    const old = record({ created_at: '2026-11-10T00:00:00Z' });
    fetchMock.mockResolvedValueOnce(page([record(), old], `${BASE}/accounts/${ADDR}/payments?cursor=a`)).mockResolvedValue(page([record()]));
    const out = await fetchRecentPayments(ADDR, { sinceMs: Date.parse('2026-11-16T00:00:00Z') });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out).toHaveLength(2);
  });
  test('next links are rebuilt on our Horizon, never followed to another host', async () => {
    fetchMock.mockResolvedValueOnce(page([record()], 'https://evil.example/accounts/x/payments?cursor=z')).mockResolvedValueOnce(page([]));
    await fetchRecentPayments(ADDR, { sinceMs: 0 });
    expect(url(1).origin).toBe(BASE);
    expect(url(1).pathname).toBe('/accounts/x/payments');
    expect(url(1).searchParams.get('cursor')).toBe('z');
  });
  test('returns what it has when a later page fails', async () => {
    fetchMock.mockResolvedValueOnce(page([record()], `${BASE}/n`)).mockRejectedValueOnce(new Error('boom'));
    expect(await fetchRecentPayments(ADDR, { sinceMs: 0 })).toHaveLength(1);
  });
  test.each([
    ['a network error', () => Promise.reject(new Error('down'))],
    ['a timeout', () => Promise.reject(new DOMException('t', 'TimeoutError'))],
    ['a 500', () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) } as Response)],
    ['invalid JSON', () => Promise.resolve({ ok: true, status: 200, json: async () => { throw new Error('bad'); } } as unknown as Response)],
    ['an unexpected shape', () => Promise.resolve({ ok: true, status: 200, json: async () => ({ nope: 1 }) } as Response)],
  ])('%s gives an empty list', async (_n, impl) => {
    fetchMock.mockImplementation(impl);
    expect(await fetchRecentPayments(ADDR, { sinceMs: 0 })).toEqual([]);
  });
});

describe('fetchAccountStatus', () => {
  const account = (balances: unknown[]) => ({ ok: true, status: 200, json: async () => ({ balances }) } as Response);
  test('an account with a USDC trustline for the configured issuer', async () => {
    fetchMock.mockResolvedValueOnce(account([{ asset_type: 'native', balance: '1' }, { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: ISSUER, balance: '0' }]));
    expect(await fetchAccountStatus(ADDR)).toEqual({ exists: true, usdcTrustline: true });
    expect(url(0).pathname).toBe(`/accounts/${ADDR}`);
  });
  test('a trustline for another issuer, or none, is no USDC trustline', async () => {
    fetchMock.mockResolvedValueOnce(account([{ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: Keypair.random().publicKey() }]));
    expect(await fetchAccountStatus(ADDR)).toEqual({ exists: true, usdcTrustline: false });
    fetchMock.mockResolvedValueOnce(account([{ asset_type: 'native' }]));
    expect(await fetchAccountStatus(ADDR)).toEqual({ exists: true, usdcTrustline: false });
  });
  test('when no USDC issuer is configured the trustline is unknown', async () => {
    delete process.env.STELLAR_USDC_ISSUER;
    fetchMock.mockResolvedValueOnce(account([]));
    expect(await fetchAccountStatus(ADDR)).toEqual({ exists: true, usdcTrustline: null });
  });
  test('an account response without balances leaves trustline readiness unknown', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
    expect(await fetchAccountStatus(ADDR)).toEqual({ exists: true, usdcTrustline: null });
  });
  test('404 means the account does not exist; any other failure is null', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) } as Response);
    expect(await fetchAccountStatus(ADDR)).toEqual({ exists: false, usdcTrustline: null });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) } as Response);
    expect(await fetchAccountStatus(ADDR)).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('down'));
    expect(await fetchAccountStatus(ADDR)).toBeNull();
  });
});

describe('fetchTransactionPayments', () => {
  const HASH = 'ab'.repeat(32);
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body } as Response);
  const tx = (over: Record<string, unknown> = {}) => ok({ hash: HASH, successful: true, memo_type: 'text', memo: 'SC-ABC234DEFG', created_at: '2026-11-18T00:00:00Z', ...over });
  const op = (over: Record<string, unknown> = {}) => ({
    id: '1', type: 'payment', created_at: '2026-11-18T00:00:00Z', transaction_hash: HASH, transaction_successful: true,
    to: ADDR, asset_type: 'native', amount: '12.5000000', ...over,
  });
  const ops = (records: unknown[]) => ok({ _embedded: { records } });

  test("requests the transaction and its payments, and joins the transaction's memo and outcome", async () => {
    fetchMock.mockResolvedValueOnce(tx()).mockResolvedValueOnce(ops([op()]));
    const out = await fetchTransactionPayments(HASH);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${BASE}/transactions/${HASH}`);
    expect(url(1).origin + url(1).pathname).toBe(`${BASE}/transactions/${HASH}/payments`);
    expect(url(1).searchParams.get('limit')).toBe('200');
    expect(out).toEqual([{
      transactionHash: HASH, transactionSuccessful: true, createdAt: '2026-11-18T00:00:00Z', type: 'payment', to: ADDR,
      asset: { native: true }, amount: '12.5000000', memoType: 'text', memo: 'SC-ABC234DEFG',
    }]);
  });
  test('a failed transaction is reported as unsuccessful even if the operation says otherwise', async () => {
    fetchMock.mockResolvedValueOnce(tx({ successful: false })).mockResolvedValueOnce(ops([op()]));
    expect((await fetchTransactionPayments(HASH))?.[0].transactionSuccessful).toBe(false);
  });
  test('ignores create_account and other operations', async () => {
    fetchMock.mockResolvedValueOnce(tx()).mockResolvedValueOnce(ops([op({ type: 'create_account' }), op({ type: 'manage_data' })]));
    expect(await fetchTransactionPayments(HASH)).toEqual([]);
  });
  test.each([
    ['the transaction is unknown (404)', () => { fetchMock.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) } as Response); }],
    ['Horizon fails', () => { fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) } as Response); }],
    ['the request throws (timeout)', () => { fetchMock.mockRejectedValueOnce(new Error('timeout')); }],
    ['the payments request fails', () => { fetchMock.mockResolvedValueOnce(tx()).mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) } as Response); }],
    ['the transaction body is malformed', () => { fetchMock.mockResolvedValueOnce(ok('nope')).mockResolvedValueOnce(ops([op()])); }],
    ['the payments body is malformed', () => { fetchMock.mockResolvedValueOnce(tx()).mockResolvedValueOnce(ok({ _embedded: 'x' })); }],
  ])('returns null when %s', async (_n, arrange) => {
    arrange();
    expect(await fetchTransactionPayments(HASH)).toBeNull();
  });
});
