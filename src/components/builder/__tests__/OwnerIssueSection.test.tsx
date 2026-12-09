import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OwnerIssueSection } from '@/components/builder/OwnerIssueSection';
import type { IssueMessageView, IssueThread, IssueView } from '@/lib/issues/store';
import type { OwnerOrderView } from '@/lib/ownerOrders';
import { chooseOption } from './selectHelpers';

type Summary = NonNullable<OwnerOrderView['issue']>;
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const msg = (over: Partial<IssueMessageView> = {}): IssueMessageView => ({
  id: 'm1', author: 'SHOPPER', event: null, outcome: null, body: 'Nothing came.', createdAt: '2026-11-18T03:00:00.000Z', ...over,
});
const issue = (over: Partial<IssueView> = {}): IssueView => ({
  id: 'i1', reason: 'NOT_ARRIVED', status: 'OPEN', closeReason: null, outcome: null, openedAt: '2026-11-18T03:00:00.000Z',
  proposedAt: null, closedAt: null, unread: false, messages: [msg()], ...over,
});
const thread = (over: Partial<IssueThread> = {}): IssueThread => ({ issues: [issue()], canOpen: false, shopperName: 'Ann Reyes', ...over });
const summary = (over: Partial<Summary> = {}): Summary => ({ status: 'OPEN', closeReason: null, reason: 'NOT_ARRIVED', unread: false, ...over });

const BASE = '/api/store/orders/3/issue';
let fetchMock: jest.Mock;
const serve = (first: IssueThread, writes: Record<string, () => Promise<Response>> = {}, poll: () => Promise<Response> = () => json(200, first)) => {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (!init || !init.method || init.method === 'GET') return url.includes('poll=1') ? poll() : json(200, first);
    return writes[url] ? writes[url]() : json(500, { error: 'unexpected' });
  });
};
const posts = () => fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === 'POST');
const bodyOf = (path: string) => {
  const call = posts().find(([u]) => u === path);
  return JSON.parse(String((call![1] as RequestInit).body));
};
const getCalls = () => fetchMock.mock.calls.filter(([, i]) => !i || !(i as RequestInit).method || (i as RequestInit).method === 'GET').map(([u]) => u as string);

let visibility: DocumentVisibilityState = 'visible';
beforeAll(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility }); });
beforeEach(() => { visibility = 'visible'; fetchMock = jest.fn(); global.fetch = fetchMock; });
afterEach(() => { jest.useRealTimers(); });

const renderSection = (s: Summary = summary(), onRead = jest.fn()) => {
  render(<OwnerIssueSection publicKey="GOWNER" number={3} summary={s} onRead={onRead} />);
  return onRead;
};
const show = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
  return (await screen.findAllByRole('list', { name: 'Conversation' }))[0];
};

test('collapsed: the heading, reason and status, and the New message marker; nothing is loaded yet', () => {
  serve(thread());
  renderSection(summary({ unread: true }));
  expect(screen.getByRole('heading', { level: 3, name: 'Issue' })).toBeInTheDocument();
  expect(screen.getByText("Didn't arrive · Open")).toBeInTheDocument();
  expect(screen.getByText('New message')).toBeInTheDocument();
  const toggle = screen.getByRole('button', { name: 'Show conversation' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('Show conversation loads the thread with a plain read, drops the marker and reports it read', async () => {
  serve(thread({ issues: [issue({ unread: true, messages: [msg(), msg({ id: 'm2', author: 'STORE', body: 'Checking with the courier' })] })] }));
  const onRead = renderSection(summary({ unread: true }));
  const list = await show();
  expect(getCalls()).toEqual([BASE]);
  expect(screen.getByRole('button', { name: 'Hide conversation' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByText('New message')).not.toBeInTheDocument();
  expect(onRead).toHaveBeenCalledWith(3);
  // The owner sees the shopper by their checkout name, and themselves as You.
  expect(within(list).getByText('Ann Reyes')).toBeInTheDocument();
  expect(within(list).getByText('You')).toBeInTheDocument();
  expect(within(list).getByText('Checking with the courier')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Hide conversation' }));
  expect(screen.queryByRole('list', { name: 'Conversation' })).not.toBeInTheDocument();
});

test('bodies render as text, never as markup', async () => {
  serve(thread({ issues: [issue({ messages: [msg({ body: '<script>alert(1)</script><b>bold</b>' })] })] }));
  renderSection();
  const list = await show();
  expect(within(list).getByText('<script>alert(1)</script><b>bold</b>')).toBeInTheDocument();
  expect(list.querySelector('script, b')).toBeNull();
});

test('OPEN: a reply box with Reply, and Mark resolved', async () => {
  serve(thread());
  renderSection();
  await show();
  expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reply' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Mark resolved' })).toBeInTheDocument();
  expect(screen.queryByText('Waiting for the shopper to confirm.')).not.toBeInTheDocument();
});

test('PROPOSED: Reply stays, Mark resolved goes, and the owner is told who is next', async () => {
  const p = issue({ status: 'PROPOSED', outcome: 'REFUNDED', messages: [msg(), msg({ id: 'm2', author: 'STORE', event: 'PROPOSED', outcome: 'REFUNDED', body: 'Refunded in full.' })] });
  serve(thread({ issues: [p] }));
  renderSection(summary({ status: 'PROPOSED' }));
  expect(screen.getByText("Didn't arrive · Marked resolved")).toBeInTheDocument();
  await show();
  expect(screen.getByText('Waiting for the shopper to confirm.')).toBeInTheDocument();
  expect(screen.getByText('You marked this resolved: Refund reported by store')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reply' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mark resolved' })).not.toBeInTheDocument();
});

test('CLOSED: read-only', async () => {
  serve(thread({ issues: [issue({ status: 'CLOSED', closeReason: 'CONFIRMED' })] }));
  renderSection(summary({ status: 'CLOSED', closeReason: 'CONFIRMED' }));
  expect(screen.getByText("Didn't arrive · Resolved")).toBeInTheDocument();
  await show();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reply' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mark resolved' })).not.toBeInTheDocument();
});

test('earlier issues sit under a details summary, read-only', async () => {
  const earlier = issue({ id: 'i0', reason: 'PAYMENT', status: 'CLOSED', closeReason: 'WITHDRAWN', messages: [msg({ id: 'old', body: 'Charged twice' })] });
  serve(thread({ issues: [issue(), earlier] }));
  renderSection();
  await show();
  const earlierIssue = screen.getByText('Earlier issue: Payment problem · Withdrawn');
  expect(earlierIssue.tagName).toBe('SUMMARY');
  expect(within(earlierIssue.closest('details')!).getByText('Charged twice')).toBeInTheDocument();
  expect(screen.getAllByRole('textbox')).toHaveLength(1);
});

test('a reply posts { body }, clears the box, keeps focus there and announces it', async () => {
  const after = thread({ issues: [issue({ messages: [msg(), msg({ id: 'm2', author: 'STORE', body: 'On its way' })] })] });
  serve(thread(), { [`${BASE}/messages`]: () => json(200, after) });
  renderSection();
  await show();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), '  On its way ');
  await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
  expect(await screen.findByText('On its way')).toBeInTheDocument();
  expect(bodyOf(`${BASE}/messages`)).toEqual({ body: 'On its way' });
  const box = screen.getByRole('textbox', { name: 'Message' });
  expect(box).toHaveValue('');
  expect(box).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('Reply sent.');
});

test('an empty reply says Write a message. without a request', async () => {
  serve(thread());
  renderSection();
  await show();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), '   ');
  await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Write a message.');
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
  expect(posts()).toHaveLength(0);
});

test('Mark resolved needs an outcome and a message before it sends anything', async () => {
  serve(thread());
  renderSection();
  await show();
  await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
  expect(screen.getByRole('combobox', { name: 'Outcome' })).toHaveFocus();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Refunded');
  await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose an outcome.');
  await chooseOption('Outcome', 'Refund reported by store');
  await userEvent.clear(screen.getByRole('textbox', { name: 'Message' }));
  await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Write a message.');
  expect(posts()).toHaveLength(0);
});

test('Mark resolved posts { outcome, body }, then waits for the shopper with the reply box focused', async () => {
  const proposed = issue({ status: 'PROPOSED', outcome: 'REPLACED', messages: [msg(), msg({ id: 'm2', author: 'STORE', event: 'PROPOSED', outcome: 'REPLACED', body: 'Sent a new one.' })] });
  serve(thread(), { [`${BASE}/propose`]: () => json(200, thread({ issues: [proposed] })) });
  renderSection();
  await show();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'draft reply');
  await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
  await chooseOption('Outcome', 'Replaced or re-sent');
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Sent a new one.');
  await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
  expect(await screen.findByText('Waiting for the shopper to confirm.')).toBeInTheDocument();
  expect(bodyOf(`${BASE}/propose`)).toEqual({ outcome: 'REPLACED', body: 'Sent a new one.' });
  expect(screen.getByText("Didn't arrive · Marked resolved")).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Marked resolved.');
  // The reply box comes back with what was typed in it before.
  const box = screen.getByRole('textbox', { name: 'Message' });
  expect(box).toHaveValue('draft reply');
  expect(box).toHaveFocus();
});

test('a 409 keeps the text, shows the error and re-reads the thread', async () => {
  const closed = thread({ issues: [issue({ status: 'CLOSED', closeReason: 'WITHDRAWN' })] });
  let reads = 0;
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return json(409, { error: 'This issue has changed. Reload to see the latest.' });
    reads += 1;
    return json(200, reads === 1 ? thread() : closed);
  });
  renderSection();
  await show();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello?');
  await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
  expect(await screen.findByText("Didn't arrive · Withdrawn")).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('This issue has changed. Reload to see the latest.');
  expect(getCalls()).toEqual([BASE, BASE]);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Issue' })).toHaveFocus();
});

test('a 401 tells the app the session expired', async () => {
  const expired = jest.fn();
  window.addEventListener('sorocart-session-expired', expired);
  serve(thread(), { [`${BASE}/messages`]: () => json(401, { error: 'Sign in again.' }) });
  renderSection();
  await show();
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hi');
  await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again.');
  expect(expired).toHaveBeenCalled();
  window.removeEventListener('sorocart-session-expired', expired);
});

test('while open it polls with poll=1 every 30 s; a poll never touches the typed text and flags a new message', async () => {
  jest.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const later = thread({ issues: [issue({ unread: true, messages: [msg(), msg({ id: 'm2', body: 'Still nothing' })] })] });
  serve(thread(), {}, () => json(200, later));
  renderSection();
  await user.click(screen.getByRole('button', { name: 'Show conversation' }));
  await screen.findByRole('list', { name: 'Conversation' });
  await user.type(screen.getByRole('textbox', { name: 'Message' }), 'typing');
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(await screen.findByText('Still nothing')).toBeInTheDocument();
  expect(getCalls()).toEqual([BASE, `${BASE}?poll=1`]);
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('typing');
  expect(screen.getByRole('status')).toHaveTextContent('New message');
  await user.click(screen.getByRole('button', { name: 'Hide conversation' }));
  await act(async () => { jest.advanceTimersByTime(60_000); });
  await waitFor(() => expect(getCalls()).toHaveLength(2));
});

test('a failed load says so and can be retried', async () => {
  fetchMock.mockImplementationOnce(() => json(500, { error: 'boom' }));
  renderSection(summary({ unread: true }));
  await userEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this conversation.");
  // Still unread on the server, so the marker stays.
  expect(screen.getByText('New message')).toBeInTheDocument();
  serve(thread());
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('list', { name: 'Conversation' })).toBeInTheDocument();
  expect(screen.queryByText('New message')).not.toBeInTheDocument();
});
