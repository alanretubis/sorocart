import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrderIssuePanel } from '@/components/storefront/OrderIssuePanel';
import type { IssueMessageView, IssueThread, IssueView } from '@/lib/issues/store';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const msg = (over: Partial<IssueMessageView> = {}): IssueMessageView => ({
  id: 'm1', author: 'SHOPPER', event: null, outcome: null, body: "It's been a week and nothing came.", createdAt: '2026-11-18T03:00:00.000Z', ...over,
});
const issue = (over: Partial<IssueView> = {}): IssueView => ({
  id: 'i1', reason: 'NOT_ARRIVED', status: 'OPEN', closeReason: null, outcome: null, openedAt: '2026-11-18T03:00:00.000Z',
  proposedAt: null, closedAt: null, unread: false, messages: [msg()], ...over,
});
const thread = (over: Partial<IssueThread> = {}): IssueThread => ({ issues: [], canOpen: true, shopperName: 'Ann', ...over });
const proposed = () => issue({
  status: 'PROPOSED', outcome: 'REPLACED', proposedAt: '2026-11-19T03:00:00.000Z', unread: true,
  messages: [msg(), msg({ id: 'm2', author: 'STORE', event: 'PROPOSED', outcome: 'REPLACED', body: 'Sent a new one.' })],
});

const BASE = '/api/shopper/orders/3/issue';
let fetchMock: jest.Mock;
// Answers each request by method and path; `first` is the thread the plain GET returns.
const serve = (first: IssueThread, writes: Record<string, () => Promise<Response>> = {}, poll: () => Promise<Response> = () => json(200, first)) => {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (!init || !init.method || init.method === 'GET') return url.includes('poll=1') ? poll() : json(200, first);
    const path = url.split('?')[0];
    return writes[path] ? writes[path]() : json(500, { error: 'unexpected' });
  });
};
const bodyOf = (path: string) => {
  const call = fetchMock.mock.calls.find(([u, i]) => u === path && (i as RequestInit | undefined)?.method === 'POST');
  return JSON.parse(String((call![1] as RequestInit).body));
};
const getCalls = () => fetchMock.mock.calls.filter(([, i]) => !i || !(i as RequestInit).method || (i as RequestInit).method === 'GET').map(([u]) => u as string);

let visibility: DocumentVisibilityState = 'visible';
beforeAll(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility }); });
beforeEach(() => { visibility = 'visible'; fetchMock = jest.fn(); global.fetch = fetchMock; });

const chooseReason = async (label: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: 'What went wrong?' }));
  await userEvent.click(await screen.findByRole('option', { name: label }));
};

test('no issue yet: the section offers Report a problem, which reveals the reason, message and Send', async () => {
  serve(thread());
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  expect(await screen.findByRole('heading', { name: 'Problem with this order?' })).toBeInTheDocument();
  expect(getCalls()).toEqual([`${BASE}?store=GABC`]);
  expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  expect(screen.getByRole('combobox', { name: 'What went wrong?' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
});

test('opening posts store, reason and body, then shows the thread with an empty, focused message box', async () => {
  const opened = thread({ canOpen: false, issues: [issue({ messages: [msg({ body: 'Nothing came' })] })] });
  serve(thread(), { [BASE]: () => json(201, opened) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
  await chooseReason("Didn't arrive");
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Nothing came');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('heading', { name: "Problem: Didn't arrive · Open" })).toBeInTheDocument();
  expect(bodyOf(BASE)).toEqual({ store: 'GABC', reason: 'NOT_ARRIVED', body: 'Nothing came' });
  expect(within(screen.getByRole('list', { name: 'Conversation' })).getByText('Nothing came')).toBeInTheDocument();
  const box = screen.getByRole('textbox', { name: 'Message' });
  expect(box).toHaveValue('');
  expect(box).toHaveFocus();
});

test('Send with no reason or an empty message says what is missing and posts nothing', async () => {
  serve(thread());
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Hello');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose what went wrong.');
  await chooseReason('Refund');
  await userEvent.clear(screen.getByRole('textbox', { name: 'Message' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), '   ');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Write a message.');
  expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'POST')).toBe(false);
});

test('an open issue shows its heading, the new-reply marker, the conversation, a reply box and Withdraw issue', async () => {
  serve(thread({ canOpen: false, issues: [issue({ unread: true, messages: [msg(), msg({ id: 'm2', author: 'STORE', body: 'Checking with the courier' })] })] }));
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  expect(await screen.findByRole('heading', { name: "Problem: Didn't arrive · Open" })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('New reply from the store');
  expect(screen.getByText('Checking with the courier')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Withdraw issue' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'That fixed it' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Report a problem' })).not.toBeInTheDocument();
});

test('a reply posts to messages, clears the box and keeps focus there', async () => {
  const before = thread({ canOpen: false, issues: [issue()] });
  const after = thread({ canOpen: false, issues: [issue({ messages: [msg(), msg({ id: 'm2', body: 'Any news?' })] })] });
  serve(before, { [`${BASE}/messages`]: () => json(200, after) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.type(await screen.findByRole('textbox', { name: 'Message' }), 'Any news?');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('Any news?')).toBeInTheDocument();
  expect(bodyOf(`${BASE}/messages`)).toEqual({ store: 'GABC', body: 'Any news?' });
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
});

test('a proposal shows the choice; That fixed it posts confirm and moves focus to the heading', async () => {
  const closed = thread({ canOpen: true, issues: [issue({ ...proposed(), status: 'CLOSED', closeReason: 'CONFIRMED', unread: false })] });
  serve(thread({ canOpen: false, issues: [proposed()] }), { [`${BASE}/answer`]: () => json(200, closed) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  expect(await screen.findByRole('heading', { name: "Problem: Didn't arrive · Marked resolved" })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'The store marked this resolved: Replaced or re-sent' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Not fixed' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'That fixed it' }));
  const heading = await screen.findByRole('heading', { name: "Problem: Didn't arrive · Resolved" });
  expect(bodyOf(`${BASE}/answer`)).toEqual({ store: 'GABC', answer: 'confirm' });
  expect(heading).toHaveFocus();
  // Closed: read-only, and a new problem may be reported.
  expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Report a problem' })).toBeInTheDocument();
});

test('Not fixed posts reopen', async () => {
  serve(thread({ canOpen: false, issues: [proposed()] }), { [`${BASE}/answer`]: () => json(200, thread({ canOpen: false, issues: [issue()] })) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Not fixed' }));
  expect(await screen.findByRole('heading', { name: "Problem: Didn't arrive · Open" })).toBeInTheDocument();
  expect(bodyOf(`${BASE}/answer`)).toEqual({ store: 'GABC', answer: 'reopen' });
});

test('writing while a resolution is proposed keeps the choice on show', async () => {
  const after = proposed();
  after.messages.push(msg({ id: 'm3', body: 'Thanks!' }));
  serve(thread({ canOpen: false, issues: [proposed()] }), { [`${BASE}/messages`]: () => json(200, thread({ canOpen: false, issues: [{ ...after, unread: false }] })) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.type(await screen.findByRole('textbox', { name: 'Message' }), 'Thanks!');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('Thanks!')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'That fixed it' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Not fixed' })).toBeInTheDocument();
});

test('Withdraw issue asks first, then posts withdraw', async () => {
  const withdrawn = thread({ canOpen: true, issues: [issue({ status: 'CLOSED', closeReason: 'WITHDRAWN' })] });
  serve(thread({ canOpen: false, issues: [issue()] }), { [`${BASE}/answer`]: () => json(200, withdrawn) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Withdraw issue' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Withdraw this issue?' });
  expect(dialog).toHaveTextContent('The store will see that you withdrew it.');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep issue' }));
  expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'POST')).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'Withdraw issue' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw issue' }));
  const heading = await screen.findByRole('heading', { name: "Problem: Didn't arrive · Withdrawn" });
  expect(bodyOf(`${BASE}/answer`)).toEqual({ store: 'GABC', answer: 'withdraw' });
  await waitFor(() => expect(heading).toHaveFocus());
});

test('no issue and outside the window: the window message, no button', async () => {
  serve(thread({ canOpen: false }));
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  expect(await screen.findByText('Problems with this order can no longer be raised here.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Report a problem' })).not.toBeInTheDocument();
});

test('earlier closed problems sit below in a details element', async () => {
  serve(thread({ canOpen: false, issues: [
    issue({ id: 'i2', reason: 'REFUND' }),
    issue({ id: 'i1', status: 'CLOSED', closeReason: 'UNCONFIRMED', messages: [msg({ body: 'Old one' })] }),
  ] }));
  const { container } = render(<OrderIssuePanel publicKey="GABC" number="3" />);
  expect(await screen.findByRole('heading', { name: 'Problem: Refund · Open' })).toBeInTheDocument();
  const details = container.querySelector('details')!;
  expect(details.querySelector('summary')).toHaveTextContent("Earlier problem: Didn't arrive · Closed, unconfirmed");
  expect(within(details).getByText('Old one')).toBeInTheDocument();
});

test('message bodies with markup render as text', async () => {
  serve(thread({ canOpen: false, issues: [issue({ messages: [msg({ body: '<img src=x onerror=alert(1)>' }), msg({ id: 'm2', author: 'STORE', body: '<b>bold</b>' })] })] }));
  const { container } = render(<OrderIssuePanel publicKey="GABC" number="3" />);
  expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  expect(screen.getByText('<b>bold</b>')).toBeInTheDocument();
  expect(container.querySelector('img, b')).toBeNull();
});

test('a 429 shows the limit message in an alert linked to the message box and keeps the text', async () => {
  serve(thread({ canOpen: false, issues: [issue()] }), { [`${BASE}/messages`]: () => json(429, { error: "You've sent a lot of messages today. Please try again tomorrow." }) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  const box = await screen.findByRole('textbox', { name: 'Message' });
  await userEvent.type(box, 'One more');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("You've sent a lot of messages today. Please try again tomorrow.");
  expect(box).toHaveValue('One more');
  expect(box).toHaveAttribute('aria-describedby', alert.id);
  expect(box).toHaveAttribute('aria-invalid', 'true');
});

test('a 409 shows the error, keeps the text and re-reads the thread', async () => {
  serve(thread({ canOpen: false, issues: [issue()] }), { [`${BASE}/messages`]: () => json(409, { error: 'This issue has changed. Reload to see the latest.' }) });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  const box = await screen.findByRole('textbox', { name: 'Message' });
  await userEvent.type(box, 'Hello?');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This issue has changed. Reload to see the latest.');
  expect(box).toHaveValue('Hello?');
  await waitFor(() => expect(getCalls()).toEqual([`${BASE}?store=GABC`, `${BASE}?store=GABC`]));
});

test('polls with poll=1 on focus while visible, never while hidden, and keeps the typed text', async () => {
  const later = thread({ canOpen: false, issues: [issue({ unread: true, messages: [msg(), msg({ id: 'm2', author: 'STORE', body: 'Found it' })] })] });
  serve(thread({ canOpen: false, issues: [issue()] }), {}, () => json(200, later));
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  const box = await screen.findByRole('textbox', { name: 'Message' });
  await userEvent.type(box, 'Half a thought');
  visibility = 'hidden';
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(getCalls()).toEqual([`${BASE}?store=GABC`]);
  visibility = 'visible';
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(await screen.findByText('Found it')).toBeInTheDocument();
  expect(getCalls()).toEqual([`${BASE}?store=GABC`, `${BASE}?store=GABC&poll=1`]);
  expect(screen.getByRole('status')).toHaveTextContent('New reply from the store');
  expect(box).toHaveValue('Half a thought');
});

test('a message 409 whose re-read finds the issue closed keeps the error, focuses the heading and keeps the text for a new report', async () => {
  const changed = "This issue has changed. Reload to see the latest.";
  const closed = thread({ canOpen: true, issues: [issue({ status: 'CLOSED', closeReason: 'UNCONFIRMED' })] });
  serve(thread({ canOpen: false, issues: [issue()] }), { [`${BASE}/messages`]: () => { serve(closed); return json(409, { error: changed }); } });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.type(await screen.findByRole('textbox', { name: 'Message' }), 'Still waiting');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  const heading = await screen.findByRole('heading', { name: "Problem: Didn't arrive · Closed, unconfirmed" });
  expect(screen.getByRole('alert')).toHaveTextContent(changed);
  await waitFor(() => expect(heading).toHaveFocus());
  expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Still waiting');
});

test('an answer 409 whose re-read finds the issue closed keeps the error and focuses the heading', async () => {
  const changed = "This issue has changed. Reload to see the latest.";
  const closed = thread({ canOpen: true, issues: [issue({ ...proposed(), status: 'CLOSED', closeReason: 'UNCONFIRMED', unread: false })] });
  serve(thread({ canOpen: false, issues: [proposed()] }), { [`${BASE}/answer`]: () => { serve(closed); return json(409, { error: changed }); } });
  render(<OrderIssuePanel publicKey="GABC" number="3" />);
  await userEvent.type(await screen.findByRole('textbox', { name: 'Message' }), 'Draft');
  await userEvent.click(screen.getByRole('button', { name: 'Not fixed' }));
  const heading = await screen.findByRole('heading', { name: "Problem: Didn't arrive · Closed, unconfirmed" });
  expect(screen.getByRole('alert')).toHaveTextContent(changed);
  await waitFor(() => expect(heading).toHaveFocus());
  await userEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Draft');
});
