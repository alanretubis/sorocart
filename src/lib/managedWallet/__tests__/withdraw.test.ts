/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { assertWalletEmptied, readManagedWallet, startWithdrawal } from '../withdraw';
import { FystackError, readBalances, readWithdrawal, requestWithdrawal } from '../fystack';

jest.mock('@/lib/db/prisma', () => ({ prisma: { managedWallet: { findUnique: jest.fn() }, managedWithdrawal: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() } } }));
jest.mock('../fystack', () => ({ ...jest.requireActual('../fystack'), readBalances: jest.fn(), readWithdrawal: jest.fn(), requestWithdrawal: jest.fn() }));

const m = (fn: unknown) => fn as jest.Mock;
const config = { endpoint: 'http://x', apiKey: 'k', apiSecret: 's' };
const OWN = 'GDXC4ZR3VEYIE2YFGBQKNZXOTM3K6PNG7XIACPES6LDZMPHIXONC3LDT';
const TO = 'GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR';
const ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const ID = '0b9f6a5e-3c0e-4a53-9a55-0d0f5d3c1a11';
const NOW = new Date('2026-12-16T12:00:00Z');
const originalFetch = global.fetch;
let rows: Record<string, unknown>[];
let destination: { status: number; usdc: boolean };
const ask = (over: object = {}) => startWithdrawal(config, 'user1', { id: ID, assetCode: 'USDC', amount: '2.5', destination: TO, ...over }, NOW);
const row = (over: object = {}) => ({ id: ID, userId: 'user1', assetCode: 'USDC', amount: new Prisma.Decimal('2.5'), destination: TO, status: 'REQUESTED', providerId: null, txHash: null, createdAt: NOW, ...over });

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost:3000';
  process.env.STELLAR_USDC_ISSUER = ISSUER;
  rows = [];
  destination = { status: 200, usdc: true };
  m(prisma.managedWallet.findUnique).mockResolvedValue({ providerId: 'w1', publicKey: OWN });
  m(prisma.managedWithdrawal.create).mockImplementation(async ({ data }) => { const r = row({ ...data, amount: new Prisma.Decimal(data.amount) }); rows.push(r); return r; });
  m(prisma.managedWithdrawal.update).mockImplementation(async ({ where, data }) => Object.assign(rows.find((r) => r.id === where.id)!, data));
  m(prisma.managedWithdrawal.findMany).mockImplementation(async () => rows);
  m(readBalances).mockResolvedValue({ XLM: '100', USDC: '10' });
  m(requestWithdrawal).mockResolvedValue({ id: 'p1', status: 'PROCESSING', txHash: null });
  global.fetch = jest.fn(async () => new Response(JSON.stringify({ balances: destination.usdc ? [{ asset_code: 'USDC', asset_issuer: ISSUER }] : [] }), { status: destination.status })) as unknown as typeof fetch;
});
afterEach(() => { global.fetch = originalFetch; });

test('records the withdrawal before asking for it, under the same id', async () => {
  m(requestWithdrawal).mockImplementation(async () => { expect(rows).toHaveLength(1); return { id: 'p1', status: 'PROCESSING', txHash: null }; });
  expect(await ask()).toEqual({ id: ID, assetCode: 'USDC', amount: '2.5', destination: TO, state: 'pending', txHash: null, createdAt: NOW.toISOString() });
  expect(requestWithdrawal).toHaveBeenCalledWith(config, 'w1', { id: ID, assetCode: 'USDC', amount: '2.5', destination: TO });
  expect(rows[0]).toMatchObject({ status: 'PROCESSING', providerId: 'p1' });
});

test.each([
  [{ amount: '0' }, 'Enter an amount above zero, with up to 7 decimals.'],
  [{ amount: '1.12345678' }, 'Enter an amount above zero, with up to 7 decimals.'],
  [{ amount: '-1' }, 'Enter an amount above zero, with up to 7 decimals.'],
  [{ amount: 5 }, 'Enter an amount above zero, with up to 7 decimals.'],
  [{ amount: '10.0000001' }, 'You can withdraw up to 10 USDC.'],
  [{ assetCode: 'XLM', amount: '98.1' }, 'You can withdraw up to 98 XLM. 2 XLM stay in the wallet to keep it open and pay fees.'],
  [{ assetCode: 'BTC' }, 'Choose XLM or USDC.'],
  [{ destination: 'GABC' }, 'Enter a Stellar address. It starts with G and has 56 characters.'],
  [{ destination: OWN }, 'That is this wallet. Enter another address.'],
  [{ id: 'x' }, 'Invalid request'],
])('refuses %j before anything is recorded', async (over, message) => {
  await expect(ask(over)).rejects.toMatchObject({ status: 400, message });
  expect(prisma.managedWithdrawal.create).not.toHaveBeenCalled();
  expect(requestWithdrawal).not.toHaveBeenCalled();
});

test('refuses an address that could not receive it', async () => {
  destination.usdc = false;
  await expect(ask()).rejects.toMatchObject({ status: 400, message: 'This address cannot receive USDC yet. Its owner needs to add USDC to their wallet first.' });
  expect(await ask({ assetCode: 'XLM' })).toMatchObject({ state: 'pending' });
  destination.status = 404;
  await expect(ask({ assetCode: 'XLM' })).rejects.toMatchObject({ status: 400, message: 'This address is not active on Stellar Testnet yet.' });
});

test('USDC is not sent to its issuer, which the wallet service refuses', async () => {
  destination.usdc = false;
  await expect(ask({ destination: ISSUER })).rejects.toMatchObject({ status: 400 });
  expect(requestWithdrawal).not.toHaveBeenCalled();
});

test('the same request sent twice is one withdrawal', async () => {
  m(prisma.managedWithdrawal.create).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }));
  m(prisma.managedWithdrawal.findUnique).mockResolvedValue(row({ status: 'SUCCESS', txHash: 'ab' }));
  expect(await ask()).toMatchObject({ state: 'done', txHash: 'ab' });
  expect(requestWithdrawal).not.toHaveBeenCalled();
  m(prisma.managedWithdrawal.findUnique).mockResolvedValue(row({ userId: 'someone-else' }));
  await expect(ask()).rejects.toMatchObject({ status: 400 });
});

test('a refusal fails the withdrawal; a lost answer leaves it open', async () => {
  m(requestWithdrawal).mockRejectedValueOnce(new FystackError(400, false, 'no'));
  expect(await ask()).toMatchObject({ state: 'failed' });
  rows = [];
  m(requestWithdrawal).mockRejectedValueOnce(new FystackError(null, true, 'lost'));
  expect(await ask()).toMatchObject({ state: 'pending' });
  expect(rows[0]).toMatchObject({ status: 'REQUESTED', providerId: null });
});

test('reading the wallet follows up what is not finished', async () => {
  rows = [row({ id: 'a', status: 'PROCESSING', providerId: 'p1' }), row({ id: 'b' }), row({ id: 'c', status: 'SUCCESS', providerId: 'p3', txHash: 'cc' })];
  m(readWithdrawal).mockResolvedValue({ id: 'p1', status: 'SUCCESS', txHash: 'aa' });
  const wallet = await readManagedWallet(config, 'user1', NOW);
  expect(wallet).toMatchObject({ address: OWN, balances: { XLM: '100', USDC: '10' }, available: { XLM: '98', USDC: '10' } });
  expect(wallet!.withdrawals.map((w) => [w.id, w.state, w.txHash])).toEqual([['a', 'done', 'aa'], ['b', 'pending', null], ['c', 'done', 'cc']]);
  // The lost one is asked for again under its own id, which the service carries out only once.
  expect(requestWithdrawal).toHaveBeenCalledTimes(1);
  expect(requestWithdrawal).toHaveBeenCalledWith(config, 'w1', expect.objectContaining({ id: 'b' }));
});

test('an answer lost for most of a day is never asked for again, as the service forgets ids after 24 hours', async () => {
  rows = [row({ createdAt: new Date(NOW.getTime() - 23 * 3_600_000) })];
  expect((await readManagedWallet(config, 'user1', NOW))!.withdrawals[0].state).toBe('unknown');
  expect(requestWithdrawal).not.toHaveBeenCalled();
});

test('the address and history still show when the service does not answer', async () => {
  rows = [row({ status: 'PROCESSING', providerId: 'p1' })];
  m(readBalances).mockRejectedValue(new FystackError(null, true, 'x'));
  m(readWithdrawal).mockRejectedValue(new FystackError(null, true, 'x'));
  expect(await readManagedWallet(config, 'user1', NOW)).toMatchObject({ address: OWN, balances: null, available: null, withdrawals: [{ state: 'pending' }] });
});

test('an account is not deleted over money left in its wallet, unless its owner says so', async () => {
  await expect(assertWalletEmptied(config, 'user1', false)).rejects.toMatchObject({ status: 409, code: 'wallet_not_empty' });
  await assertWalletEmptied(config, 'user1', true);
  m(readBalances).mockResolvedValue({ XLM: '2', USDC: '0' });
  await assertWalletEmptied(config, 'user1', false);
  m(readBalances).mockRejectedValue(new FystackError(null, true, 'x'));
  await expect(assertWalletEmptied(config, 'user1', false)).rejects.toMatchObject({ status: 409, code: 'wallet_not_empty' });
  m(prisma.managedWallet.findUnique).mockResolvedValue(null);
  await assertWalletEmptied(config, 'user1', false);
});
