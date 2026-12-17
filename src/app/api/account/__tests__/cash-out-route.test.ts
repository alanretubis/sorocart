/** @jest-environment node */
import { GET, POST } from '@/app/api/account/cash-out/route';
import { ApiError } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { cashOutWallet, quoteCashOut, readCashOuts } from '@/lib/gaian/cashOut';

jest.mock('@/lib/auth/session', () => ({ ...jest.requireActual('@/lib/auth/session'), requireOwner: jest.fn() }));
jest.mock('@/lib/gaian/cashOut', () => ({ cashOutWallet: jest.fn(), prepareCashOut: jest.fn(), quoteCashOut: jest.fn(), readCashOuts: jest.fn(), sendCashOut: jest.fn() }));
jest.mock('@/lib/rateLimit', () => ({ enforceLimit: jest.fn() }));
const m = (fn: unknown) => fn as jest.Mock;
const URL_ = 'http://localhost:3000/api/account/cash-out';
const post = (body: object) => POST(new Request(URL_, { method: 'POST', body: JSON.stringify(body) }));
const get = async () => (await GET(new Request(URL_))).json();

beforeEach(() => {
  jest.resetAllMocks();
  process.env.NEXTAUTH_URL = 'http://localhost:3000'; process.env.GAIAN_API_KEY = 'k'; process.env.GAIAN_API_SECRET = 's';
  m(requireOwner).mockResolvedValue({ userId: 'u1' });
});
afterAll(() => { delete process.env.GAIAN_API_KEY; delete process.env.GAIAN_API_SECRET; });

test('is offered only with an own wallet, and only where it is set up', async () => {
  m(cashOutWallet).mockResolvedValue(null);
  expect(await get()).toEqual({ available: false, cashOuts: [] });
  m(cashOutWallet).mockResolvedValue('G'); m(readCashOuts).mockResolvedValue([]);
  expect(await get()).toEqual({ available: true, cashOuts: [] });
  delete process.env.GAIAN_API_KEY;
  expect(await get()).toEqual({ available: false, cashOuts: [] });
  expect((await post({ action: 'quote' })).status).toBe(404);
});

test('acts only for the signed-in account, and refuses an unknown action', async () => {
  m(quoteCashOut).mockResolvedValue({ id: 'c1' });
  expect(await (await post({ action: 'quote', code: 'c', amount: '1', userId: 'someone' })).json()).toEqual({ quote: { id: 'c1' } });
  expect(m(quoteCashOut).mock.calls[0][1]).toBe('u1');
  expect((await post({ action: 'other' })).status).toBe(400);
  m(requireOwner).mockRejectedValue(new ApiError(401, 'Sign in'));
  expect((await post({ action: 'quote' })).status).toBe(401);
});
