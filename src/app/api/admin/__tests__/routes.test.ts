/** @jest-environment node */
import { ApiError } from '@/lib/auth/http';
import { requirePlatformAdmin } from '@/lib/platformAdmin/access';
import { changeBilling } from '@/lib/platformAdmin/billing';
import { readDashboard } from '@/lib/platformAdmin/dashboard';
import { changeStatement, previewStatement, readStatements } from '@/lib/platformAdmin/statements';
import { GET as dashboard, POST as billing } from '@/app/api/admin/route';
import { GET as statements, POST as statement } from '@/app/api/admin/statements/route';

jest.mock('@/lib/platformAdmin/access', () => ({ requirePlatformAdmin: jest.fn() }));
jest.mock('@/lib/platformAdmin/billing', () => ({ changeBilling: jest.fn() }));
jest.mock('@/lib/platformAdmin/dashboard', () => ({ readDashboard: jest.fn() }));
jest.mock('@/lib/platformAdmin/statements', () => ({ changeStatement: jest.fn(), previewStatement: jest.fn(), readStatements: jest.fn() }));

const access = requirePlatformAdmin as jest.Mock;
const work = [changeBilling, readDashboard, changeStatement, previewStatement, readStatements] as jest.Mock[];
const post = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) });
const STORE_ACTION = { action: 'issue', storeId: 's2', asset: 'XLM', month: '2026-01', token: 't', reason: 'r' };

beforeEach(() => {
  jest.resetAllMocks();
  access.mockRejectedValue(new ApiError(403, 'This account does not have platform admin access.'));
});

test.each([
  ['GET /api/admin', () => dashboard(new Request('http://localhost/api/admin?q=G'))],
  ['POST /api/admin', () => billing(post('/api/admin', { ...STORE_ACTION, action: 'saveSubscription' }))],
  ['GET /api/admin/statements', () => statements(new Request('http://localhost/api/admin/statements?wallet=G'))],
  ['POST /api/admin/statements (preview)', () => statement(post('/api/admin/statements', { ...STORE_ACTION, action: 'preview' }))],
  ['POST /api/admin/statements (issue)', () => statement(post('/api/admin/statements', STORE_ACTION))],
])('%s checks platform admin access before doing anything', async (_name, call) => {
  const response = await call();
  expect(response.status).toBe(403);
  expect(access).toHaveBeenCalledTimes(1);
  for (const fn of work) expect(fn).not.toHaveBeenCalled();
});

const ADMIN = { userId: 'admin', wallet: null, email: 'admin@example.com', method: 'GOOGLE', codeAt: new Date() };
const codeMinutesAgo = (minutes: number) => ({ ...ADMIN, codeAt: new Date(Date.now() - minutes * 60_000) });

test.each(['savePolicy', 'cancelPolicy', 'saveBillingSettings', 'setSuspension'])('%s needs a code from the last 15 minutes', async (action) => {
  (changeBilling as jest.Mock).mockResolvedValue({ id: 'x' });
  access.mockResolvedValue(codeMinutesAgo(16));
  const refused = await billing(post('/api/admin', { action, reason: 'r' }));
  expect(refused.status).toBe(403);
  expect((await refused.json()).code).toBe('admin_code_required');
  expect(changeBilling).not.toHaveBeenCalled();
  access.mockResolvedValue(codeMinutesAgo(14));
  expect((await billing(post('/api/admin', { action, reason: 'r' }))).status).toBe(200);
});

test('reading the dashboard and everyday changes work with an older code', async () => {
  access.mockResolvedValue(codeMinutesAgo(60 * 24 * 20));
  (changeBilling as jest.Mock).mockResolvedValue({ id: 'x' });
  (readDashboard as jest.Mock).mockResolvedValue({});
  expect((await dashboard(new Request('http://localhost/api/admin'))).status).toBe(200);
  expect((await billing(post('/api/admin', { action: 'savePlan', reason: 'r' }))).status).toBe(200);
});

test("an admin store action passes the storeId it was sent through unchanged, with the admin's email as actor", async () => {
  access.mockResolvedValue(ADMIN);
  (changeStatement as jest.Mock).mockResolvedValue({ id: 'st' });
  const response = await statement(post('/api/admin/statements', STORE_ACTION));
  expect(response.status).toBe(200);
  expect(changeStatement).toHaveBeenCalledWith('admin@example.com', STORE_ACTION);
});

test("a billing change is audited under the admin's email", async () => {
  access.mockResolvedValue(ADMIN);
  (changeBilling as jest.Mock).mockResolvedValue({ ok: true });
  const body = { ...STORE_ACTION, action: 'saveSubscription' };
  const response = await billing(post('/api/admin', body));
  expect(response.status).toBe(200);
  expect(changeBilling).toHaveBeenCalledWith('admin@example.com', body);
});
