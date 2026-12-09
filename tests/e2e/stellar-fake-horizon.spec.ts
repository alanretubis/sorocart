import { Account, Asset, BASE_FEE, Keypair, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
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

// Submitting transactions, as the browser does for Pay with Freighter.
const PASSPHRASE = 'Test SDF Network ; September 2015';
async function signedPayment(request: import('@playwright/test').APIRequestContext, from: Keypair, to: string, amount: string, opts: { asset?: Asset; signer?: Keypair; sequence?: string } = {}) {
  const acct = await (await request.get(`${FAKE_HORIZON_URL}/accounts/${from.publicKey()}`)).json();
  const tx = new TransactionBuilder(new Account(from.publicKey(), opts.sequence ?? acct.sequence), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.payment({ destination: to, asset: opts.asset ?? Asset.native(), amount }))
    .addMemo(Memo.text('SC-SUBMIT0000')).setTimeout(60).build();
  tx.sign(opts.signer ?? from);
  return tx;
}
const submit = (request: import('@playwright/test').APIRequestContext, xdr: string) => request.post(`${FAKE_HORIZON_URL}/transactions`, {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: `tx=${encodeURIComponent(xdr)}`,
});

test('a signed payment is accepted, then found by address and by hash with its memo', async ({ request }) => {
  const from = Keypair.random();
  const to = fresh();
  const tx = await signedPayment(request, from, to, '5');
  const res = await submit(request, tx.toXDR());
  expect(res.status()).toBe(200);
  const { hash } = await res.json();
  expect(hash).toBe(Buffer.from(tx.hash()).toString('hex'));
  const byAddress = (await list(request, to)).body._embedded.records;
  expect(byAddress).toHaveLength(1);
  expect(byAddress[0]).toMatchObject({ transaction_hash: hash, amount: '5.0000000', asset_type: 'native' });
  expect(byAddress[0].transaction).toMatchObject({ memo_type: 'text', memo: 'SC-SUBMIT0000' });
  const txBody = await (await request.get(`${FAKE_HORIZON_URL}/transactions/${hash}`)).json();
  expect(txBody).toMatchObject({ hash, successful: true, memo_type: 'text', memo: 'SC-SUBMIT0000' });
  const ops = await (await request.get(`${FAKE_HORIZON_URL}/transactions/${hash}/payments`)).json();
  expect(ops._embedded.records[0]).toMatchObject({ type: 'payment', to, amount: '5.0000000', transaction_hash: hash });
  expect((await request.get(`${FAKE_HORIZON_URL}/transactions/${'0'.repeat(64)}`)).status()).toBe(404);
  const acct = await (await request.get(`${FAKE_HORIZON_URL}/accounts/${from.publicKey()}`)).json();
  expect(acct.sequence).toBe('101');
});

test('bad signatures, stale sequences, missing trustlines and too little balance are refused like Horizon does', async ({ request }) => {
  const from = Keypair.random();
  const to = fresh();
  const codes = async (res: Awaited<ReturnType<typeof submit>>) => { expect(res.status()).toBe(400); return (await res.json()).extras.result_codes; };
  expect(await codes(await submit(request, (await signedPayment(request, from, to, '1', { signer: Keypair.random() })).toXDR()))).toEqual({ transaction: 'tx_bad_auth' });
  expect(await codes(await submit(request, (await signedPayment(request, from, to, '1', { sequence: '50' })).toXDR()))).toEqual({ transaction: 'tx_bad_seq' });
  expect(await codes(await submit(request, (await signedPayment(request, from, to, '1', { asset: new Asset('USDC', TEST_USDC_ISSUER) })).toXDR()))).toEqual({ transaction: 'tx_failed', operations: ['op_no_trust'] });
  await fakeHorizon.setAccount(request, from.publicKey(), { exists: true, balance: '2.0000000' });
  expect(await codes(await submit(request, (await signedPayment(request, from, to, '5')).toXDR()))).toEqual({ transaction: 'tx_failed', operations: ['op_underfunded'] });
  const gone = fresh();
  await fakeHorizon.setAccount(request, gone, { exists: false });
  expect(await codes(await submit(request, (await signedPayment(request, from, gone, '1')).toXDR()))).toEqual({ transaction: 'tx_failed', operations: ['op_no_destination'] });
  await fakeHorizon.submitTimeout(request, from.publicKey(), true);
  expect((await submit(request, (await signedPayment(request, from, to, '1')).toXDR())).status()).toBe(504);
  await fakeHorizon.submitTimeout(request, from.publicKey(), false);
  expect((await list(request, to)).body._embedded.records).toEqual([]);
});

test('USDC moves between two accounts that trust the configured issuer, and browsers may call it (CORS)', async ({ request }) => {
  const from = Keypair.random();
  const to = fresh();
  await fakeHorizon.setAccount(request, from.publicKey(), { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  await fakeHorizon.setAccount(request, to, { exists: true, usdcIssuer: TEST_USDC_ISSUER });
  const res = await submit(request, (await signedPayment(request, from, to, '4', { asset: new Asset('USDC', TEST_USDC_ISSUER) })).toXDR());
  expect(res.status()).toBe(200);
  expect(res.headers()['access-control-allow-origin']).toBe('*');
  expect((await list(request, to)).body._embedded.records[0]).toMatchObject({ asset_code: 'USDC', asset_issuer: TEST_USDC_ISSUER, amount: '4.0000000' });
  const preflight = await request.fetch(`${FAKE_HORIZON_URL}/transactions`, { method: 'OPTIONS' });
  expect(preflight.status()).toBe(204);
  expect(preflight.headers()['access-control-allow-methods']).toContain('POST');
});
