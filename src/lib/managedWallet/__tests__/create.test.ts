/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { linkWallet } from '@/lib/auth/linkWallet';
import { prisma } from '@/lib/db/prisma';
import { createManagedWallet } from '../create';
import { addUsdc, createWallet, FystackError, stellarAddress } from '../fystack';

jest.mock('@/lib/db/prisma', () => ({ prisma: { user: { findUnique: jest.fn() }, managedWallet: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() } } }));
jest.mock('@/lib/auth/linkWallet', () => ({ linkWallet: jest.fn() }));
jest.mock('../fystack', () => ({ ...jest.requireActual('../fystack'), createWallet: jest.fn(), stellarAddress: jest.fn(), addUsdc: jest.fn() }));

const m = (fn: unknown) => fn as jest.Mock;
const config = { endpoint: 'http://x', apiKey: 'k', apiSecret: 's' };
const ADDRESS = 'GDXC4ZR3VEYIE2YFGBQKNZXOTM3K6PNG7XIACPES6LDZMPHIXONC3LDT';
const ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const originalFetch = global.fetch;
let onStellar: { funded: boolean; usdc: boolean };
let asked: string[];
const create = () => createManagedWallet(config, 'user1', { pauseMs: 0 });

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost:3000';
  process.env.STELLAR_USDC_ISSUER = ISSUER;
  onStellar = { funded: false, usdc: false };
  asked = [];
  m(prisma.user.findUnique).mockResolvedValue({ publicKey: null, managedWallet: null });
  m(prisma.managedWallet.create).mockImplementation(async ({ data }) => ({ publicKey: null, ...data }));
  m(createWallet).mockResolvedValue('w1');
  m(stellarAddress).mockResolvedValue(ADDRESS);
  m(addUsdc).mockImplementation(async () => { onStellar.usdc = true; });
  global.fetch = jest.fn(async (url: string) => {
    asked.push(String(url));
    if (String(url).includes('/friendbot')) { onStellar.funded = true; return new Response('{}'); }
    if (!onStellar.funded) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ balances: [{ asset_type: 'native' }, ...(onStellar.usdc ? [{ asset_code: 'USDC', asset_issuer: ISSUER }] : [])] }));
  }) as unknown as typeof fetch;
});
afterEach(() => { global.fetch = originalFetch; });

test('makes a wallet, activates it, lets it hold USDC, and only then links it to the account', async () => {
  m(linkWallet).mockImplementation(async () => { expect(onStellar).toEqual({ funded: true, usdc: true }); });
  expect(await create()).toBe(ADDRESS);
  expect(createWallet).toHaveBeenCalledWith(config, 'SoroCart user1');
  expect(prisma.managedWallet.create).toHaveBeenCalledWith({ data: { userId: 'user1', providerId: 'w1' } });
  expect(prisma.managedWallet.update).toHaveBeenCalledWith({ where: { userId: 'user1' }, data: { publicKey: ADDRESS } });
  expect(linkWallet).toHaveBeenCalledWith('user1', ADDRESS);
});

test('an unfinished setup goes on with the same wallet', async () => {
  onStellar.funded = true;
  m(prisma.user.findUnique).mockResolvedValue({ publicKey: null, managedWallet: { providerId: 'w1', publicKey: ADDRESS } });
  expect(await create()).toBe(ADDRESS);
  expect(createWallet).not.toHaveBeenCalled();
  expect(asked.some((url) => url.includes('/friendbot'))).toBe(false);
  expect(linkWallet).toHaveBeenCalledTimes(1);
});

test('asking again when it is ready changes nothing', async () => {
  m(prisma.user.findUnique).mockResolvedValue({ publicKey: ADDRESS, managedWallet: { providerId: 'w1', publicKey: ADDRESS } });
  expect(await create()).toBe(ADDRESS);
  expect(global.fetch).not.toHaveBeenCalled();
  expect(linkWallet).not.toHaveBeenCalled();
});

test('an account with its own wallet is refused', async () => {
  m(prisma.user.findUnique).mockResolvedValue({ publicKey: 'GOWN', managedWallet: null });
  await expect(create()).rejects.toMatchObject({ status: 409, message: 'This account already has a wallet.' });
  expect(createWallet).not.toHaveBeenCalled();
});

test('two requests at once end with one wallet on the account', async () => {
  m(prisma.managedWallet.create).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }));
  m(prisma.managedWallet.findUnique).mockResolvedValue({ providerId: 'w0', publicKey: null });
  await create();
  expect(stellarAddress).toHaveBeenCalledWith(config, 'w0');
});

test('is not linked while it cannot hold USDC yet', async () => {
  m(addUsdc).mockResolvedValue(undefined);
  await expect(create()).rejects.toMatchObject({ status: 503, message: 'Your wallet is still being set up. Try again in a minute.' });
  expect(linkWallet).not.toHaveBeenCalled();
});

test('a failure of the service is told in plain words', async () => {
  m(createWallet).mockRejectedValue(new FystackError(500, true, 'The wallet service answered 500'));
  await expect(create()).rejects.toMatchObject({ status: 502, message: 'We could not set up your wallet. Try again in a minute.' });
});
