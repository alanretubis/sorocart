import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManagedWallet } from '@/components/site/ManagedWallet';

const TO = 'GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR';
const done = { id: 'w1', assetCode: 'USDC', amount: '3', destination: TO, state: 'done', txHash: 'ab'.repeat(32), createdAt: '2026-12-16T12:00:00.000Z' };
// jsdom has no crypto.randomUUID.
let ids = 0;
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { randomUUID: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}` } });
const originalFetch = global.fetch;
let wallet: unknown;
let answer: { ok: boolean; status: number; body: unknown };
const posts = () => (global.fetch as jest.Mock).mock.calls.filter(([, i]) => i?.method === 'POST').map(([, i]) => JSON.parse(i.body));
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  wallet = { address: 'GOWN', balances: { XLM: '100', USDC: '10' }, available: { XLM: '98', USDC: '10' }, withdrawals: [done] };
  answer = { ok: true, status: 200, body: { withdrawal: { ...done, id: 'w2', state: 'pending', txHash: null } } };
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? reply(answer.status, answer.body) : reply(wallet ? 200 : 404, { wallet }))) as unknown as typeof fetch;
});
afterEach(() => { global.fetch = originalFetch; });

const fill = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Withdraw' }));
  await userEvent.selectOptions(screen.getByLabelText('What to send'), 'USDC');
  await userEvent.type(screen.getByLabelText('Amount'), '2.5');
  await userEvent.type(screen.getByLabelText('Send to (Stellar address)'), TO);
};

test('shows the money and past withdrawals', async () => {
  render(<ManagedWallet accountId="a1" google />);
  expect(await screen.findByText('100 XLM')).toBeInTheDocument();
  expect(screen.getByText('10 USDC')).toBeInTheDocument();
  const past = screen.getByRole('list', { name: 'Withdrawals' });
  expect(past).toHaveTextContent('3 USDC');
  expect(past).toHaveTextContent('Sent');
  expect(within(past).getByRole('link', { name: /View transaction/ })).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/tx/${'ab'.repeat(32)}`);
});

test('an owner reviews a withdrawal before it is sent', async () => {
  render(<ManagedWallet accountId="a1" google />);
  await fill();
  expect(screen.getByText(/Do not send to an exchange/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(posts()).toEqual([]);
  expect(screen.getByText(/Send 2.5 USDC to/)).toHaveTextContent(TO);
  await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(posts()).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), assetCode: 'USDC', amount: '2.5', destination: TO }]);
  expect(await screen.findByRole('status')).toHaveTextContent('Your withdrawal is on its way.');
});

test('sending again after a lost answer repeats the same withdrawal', async () => {
  render(<ManagedWallet accountId="a1" google />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Review' }));
  answer = { ok: false, status: 500, body: { error: 'Internal Server Error' } };
  await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
  const [first, second] = posts();
  expect(second.id).toBe(first.id);
});

test('a withdrawal the server refuses shows why', async () => {
  answer = { ok: false, status: 400, body: { error: 'You can withdraw up to 10 USDC.' } };
  render(<ManagedWallet accountId="a1" google />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Review' }));
  await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('You can withdraw up to 10 USDC.');
});

test('an older sign-in is renewed with Google when it is connected', async () => {
  answer = { ok: false, status: 403, body: { error: 'To protect your money, sign in again before you withdraw.', code: 'sign_in_again' } };
  const { unmount } = render(<ManagedWallet accountId="a1" google />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Review' }));
  await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByRole('link', { name: 'Sign in again with Google' })).toHaveAttribute('href', '/api/auth/google/start?purpose=sign-in');
  unmount();
  render(<ManagedWallet accountId="a1" google={false} />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Review' }));
  await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign out, then sign in again.');
});

test('shows nothing for a wallet the owner connected', async () => {
  wallet = null;
  const { container } = render(<ManagedWallet accountId="a1" google />);
  await act(async () => {});
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

test('says when the balance could not be read', async () => {
  wallet = { address: 'GOWN', balances: null, available: null, withdrawals: [] };
  render(<ManagedWallet accountId="a1" google />);
  expect(await screen.findByText(/could not load your balance/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
});
