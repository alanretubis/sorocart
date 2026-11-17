import { Keypair } from '@stellar/stellar-sdk';
import { expect, test } from '@playwright/test';
import { fakeHorizon } from './helpers/fakeHorizon';
import { FAKE_HORIZON_URL, OTHER_ISSUER, TEST_USDC_ISSUER } from './helpers/test-stellar';

// The fake Horizon stands in for the real one in browser tests. These specs check the fake itself, with no app involved.
const fresh = () => Keypair.random().publicKey();
const list = async (request: import('@playwright/test').APIRequestContext, address: string, query = 'order=desc&limit=200&include_failed=false&join=transactions') => {
  const res = await request.get(`${FAKE_HORIZON_URL}/accounts/${address}/payments?${query}`);
  return { status: res.status(), body: await res.json() };
};

test('added payments come back newest first, joined with their transactions', async ({ request }) => {
  const a = fresh();
  await fakeHorizon.addPayment(request, { to: a, amount: '1.0000000', memo: 'SC-FIRST00000' });
  await fakeHorizon.addPayment(request, { to: a, amount: '2.0000000', asset: { code: 'USDC', issuer: TEST_USDC_ISSUER }, memo: 'SC-SECOND0000' });
  const { status, body } = await list(request, a);
  expect(status).toBe(200);
  const records = body._embedded.records;
  expect(records.map((r: { amount: string }) => r.amount)).toEqual(['2.0000000', '1.0000000']);
  expect(records[0]).toMatchObject({ type: 'payment', to: a, asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: TEST_USDC_ISSUER, transaction_successful: true });
  expect(records[0].transaction).toMatchObject({ memo_type: 'text', memo: 'SC-SECOND0000', successful: true });
  expect(records[1]).toMatchObject({ asset_type: 'native' });
});

test('payments are separate per address, and failed ones are left out when asked', async ({ request }) => {
  const a = fresh();
  const b = fresh();
  await fakeHorizon.addPayment(request, { to: a, amount: '1', memo: 'SC-AAAAAAAAAA' });
  await fakeHorizon.addPayment(request, { to: a, amount: '9', memo: 'SC-FAILED0000', successful: false });
  expect((await list(request, b)).body._embedded.records).toEqual([]);
  expect((await list(request, a)).body._embedded.records).toHaveLength(1);
  expect((await list(request, a, 'order=desc&limit=200&join=transactions')).body._embedded.records).toHaveLength(2);
});

test('paging follows the next link and ends with an empty page', async ({ request }) => {
  const a = fresh();
  for (let i = 1; i <= 3; i++) await fakeHorizon.addPayment(request, { to: a, amount: String(i), memo: `SC-PAGE${i}00000` });
  const first = await list(request, a, 'order=desc&limit=2&join=transactions');
  expect(first.body._embedded.records.map((r: { amount: string }) => r.amount)).toEqual(['3', '2']);
  const next = new URL(first.body._links.next.href);
  const second = await request.get(`${FAKE_HORIZON_URL}${next.pathname}${next.search}`);
  expect((await second.json())._embedded.records.map((r: { amount: string }) => r.amount)).toEqual(['1']);
});

test('a missing account is a 404 and an account with a USDC trustline lists it', async ({ request }) => {
  const a = fresh();
  const b = fresh();
  await fakeHorizon.setAccount(request, a, { exists: false });
  expect((await request.get(`${FAKE_HORIZON_URL}/accounts/${a}`)).status()).toBe(404);
  await fakeHorizon.setAccount(request, b, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const balances = (await (await request.get(`${FAKE_HORIZON_URL}/accounts/${b}`)).json()).balances;
  expect(balances).toContainEqual(expect.objectContaining({ asset_code: 'USDC', asset_issuer: TEST_USDC_ISSUER }));
  expect(balances).not.toContainEqual(expect.objectContaining({ asset_issuer: OTHER_ISSUER }));
});

test('fail mode answers 500 for that address only, and can be turned off', async ({ request }) => {
  const a = fresh();
  const b = fresh();
  await fakeHorizon.fail(request, a, true);
  expect((await list(request, a)).status).toBe(500);
  expect((await request.get(`${FAKE_HORIZON_URL}/accounts/${a}`)).status()).toBe(500);
  expect((await list(request, b)).status).toBe(200);
  await fakeHorizon.fail(request, a, false);
  expect((await list(request, a)).status).toBe(200);
});
