import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PlatformAdminDashboard } from '../PlatformAdminDashboard';

const EMAIL = 'admin@example.com';
const none = { items: [], page: 1, total: 0 };
const view = {
  counts: { stores: 0, published: 0, activeSubscriptions: 0 }, policy: null, scheduledPolicy: null,
  stores: {
    page: 1, total: 1,
    items: [{ id: 's1', name: 'Cafe', handle: 'cafe', publishedAt: null, user: { publicKey: null, email: 'o@example.com' }, account: { plan: null, status: 'FREE', until: null } }],
  },
  settings: { trialDays: 14, graceDays: 7, billingAddress: null }, accountPlans: [],
  plans: none, subscriptions: none, invoices: none, commissions: none, commissionTotals: [], audit: none,
};

// A small stand-in for the server: what it remembers about the session and the last code.
let signedIn: boolean;
let browserConfirmed: boolean;
let codeIsRecent: boolean;
let saves: Record<string, string>[];
const originalFetch = global.fetch;
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

beforeEach(() => {
  signedIn = true; browserConfirmed = true; codeIsRecent = false; saves = [];
  window.history.replaceState(null, '', '/admin');
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const codeNeeded = reply(403, { error: 'Enter an emailed code.', code: 'admin_code_required' });
    if (path === '/api/auth/session') return reply(200, { account: signedIn ? { id: 'a', email: EMAIL, method: 'GOOGLE' } : null });
    if (path === '/api/auth/email/start') return reply(200, { ok: true });
    if (path === '/api/auth/email/verify') { signedIn = true; browserConfirmed = true; codeIsRecent = true; return reply(200, { ok: true }); }
    if (!browserConfirmed) return codeNeeded;
    if (init?.method !== 'POST') return reply(200, view);
    if (!codeIsRecent) return codeNeeded;
    saves.push(JSON.parse(String(init.body)));
    return reply(200, { id: 'x' });
  }) as typeof fetch;
});
afterEach(() => { global.fetch = originalFetch; });

async function enterCode(scope: ReturnType<typeof within>) {
  expect(scope.getByText(`We'll email a code to ${EMAIL}.`)).toBeInTheDocument();
  fireEvent.click(scope.getByRole('button', { name: 'Email me a code' }));
  fireEvent.change(await scope.findByLabelText('Sign-in code'), { target: { value: '12345678' } });
  fireEvent.click(scope.getByRole('button', { name: 'Confirm' }));
}

async function suspendStore() {
  render(<PlatformAdminDashboard />);
  const form = within(await screen.findByRole('group', { name: 'Suspend account', hidden: true }));
  fireEvent.change(form.getByLabelText('Reason for change'), { target: { value: 'Fraud' } });
  fireEvent.click(form.getByRole('button', { name: 'Suspend account', hidden: true }));
  return within(await screen.findByRole('dialog', { name: "Confirm it's you" }));
}

test('a signed-out admin can use Google or an emailed code', async () => {
  signedIn = false;
  render(<PlatformAdminDashboard />);
  expect(await screen.findByRole('link', { name: 'Continue with Google' })).toHaveAttribute('href', '/api/auth/google/start?purpose=admin');
  expect(screen.getByLabelText('Admin email address')).toBeInTheDocument();
});

test('says so when Google sign-in failed', async () => {
  signedIn = false;
  window.history.replaceState(null, '', '/admin?signin=failed');
  render(<PlatformAdminDashboard />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in did not work');
});

test('an admin on a new browser confirms it with a code sent to the account, then sees the dashboard', async () => {
  browserConfirmed = false;
  render(<PlatformAdminDashboard />);
  await enterCode(within(await screen.findByRole('region', { name: 'Confirm this browser' })));
  expect(await screen.findByRole('heading', { name: 'Merchant stores' })).toBeInTheDocument();
});

test('a high-impact change asks for a code and then saves once, as it was entered', async () => {
  const dialog = await suspendStore();
  expect(saves).toHaveLength(0);
  await enterCode(dialog);
  await waitFor(() => expect(saves).toEqual([{ action: 'setSuspension', storeId: 's1', suspended: 'true', reason: 'Fraud' }]));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('closing the code request saves nothing and keeps the form', async () => {
  const dialog = await suspendStore();
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  expect(await screen.findByText('Not saved. This change needs an emailed code.')).toBeInTheDocument();
  expect(screen.getByDisplayValue('Fraud')).toBeInTheDocument();
  expect(saves).toHaveLength(0);
});
