import { render, screen, within } from '@testing-library/react';
import { IssueConversation } from '@/components/storefront/IssueConversation';
import type { IssueMessageView } from '@/lib/issues/store';

const msg = (over: Partial<IssueMessageView> = {}): IssueMessageView => ({
  id: 'm1', author: 'SHOPPER', event: null, outcome: null, body: "It's been a week and nothing came.", createdAt: '2026-11-18T03:00:00.000Z', ...over,
});
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

test('lists messages in order with author, date and body; the shopper sees You and Store', () => {
  render(<IssueConversation viewer="SHOPPER" shopperName="Ann" messages={[
    msg(),
    msg({ id: 'm2', author: 'STORE', body: 'Sorry! The courier has it.', createdAt: '2026-11-19T03:00:00.000Z' }),
  ]} />);
  const items = within(screen.getByRole('list', { name: 'Conversation' })).getAllByRole('listitem');
  expect(items).toHaveLength(2);
  expect(items[0]).toHaveTextContent('You');
  expect(items[0]).toHaveTextContent(day('2026-11-18T03:00:00.000Z'));
  expect(items[0]).toHaveTextContent("It's been a week and nothing came.");
  expect(items[1]).toHaveTextContent('Store');
  expect(items[1]).toHaveTextContent('Sorry! The courier has it.');
});

test('the owner sees the shopper by name and themselves as You', () => {
  render(<IssueConversation viewer="OWNER" shopperName="Ann Buyer" messages={[msg(), msg({ id: 'm2', author: 'STORE', body: 'On it' })]} />);
  const items = screen.getAllByRole('listitem');
  expect(items[0]).toHaveTextContent('Ann Buyer');
  expect(items[1]).toHaveTextContent('You');
});

test('event rows show their line for the viewer, and a proposal also shows its explanation', () => {
  const messages = [
    msg({ id: 'e1', author: 'STORE', event: 'PROPOSED', outcome: 'REFUNDED', body: 'Refund sent to your wallet.' }),
    msg({ id: 'e2', author: 'SHOPPER', event: 'REOPENED', body: '' }),
    msg({ id: 'e3', author: 'SYSTEM', event: 'AUTO_CLOSED', body: '' }),
  ];
  const { unmount } = render(<IssueConversation viewer="SHOPPER" shopperName="Ann" messages={messages} hasVerifiedRefunds={false} />);
  const items = screen.getAllByRole('listitem');
  expect(items[0]).toHaveTextContent('The store marked this resolved: Refund reported by store');
  expect(items[0]).toHaveTextContent('Store reported a refund — no verified transaction recorded.');
  expect(items[0]).toHaveTextContent('Refund sent to your wallet.');
  expect(items[1]).toHaveTextContent('Reopened: not fixed');
  expect(items[2]).toHaveTextContent('Closed automatically after 7 days');
  unmount();
  render(<IssueConversation viewer="OWNER" shopperName="Ann" messages={messages} />);
  expect(screen.getByText('You marked this resolved: Refund reported by store')).toBeInTheDocument();
  expect(screen.getByText('The shopper reopened this: not fixed')).toBeInTheDocument();
});

test('bodies with markup render as literal text and wrap', () => {
  const long = 'a'.repeat(1000);
  const { container } = render(<IssueConversation viewer="SHOPPER" shopperName="Ann" messages={[
    msg({ body: '<img src=x onerror=alert(1)>' }),
    msg({ id: 'm2', body: '<b>bold</b>' }),
    msg({ id: 'm3', body: long }),
  ]} />);
  expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  expect(screen.getByText('<b>bold</b>')).toBeInTheDocument();
  expect(container.querySelector('img, b')).toBeNull();
  expect(screen.getByText(long)).toHaveClass('whitespace-pre-wrap', '[overflow-wrap:anywhere]');
});

test('nothing is claimed about verified refunds while the records are unknown', () => {
  const messages = [msg({ id: 'e9', author: 'STORE', event: 'PROPOSED', outcome: 'REFUNDED', body: 'Sent.' })];
  const view = render(<IssueConversation messages={messages} viewer="SHOPPER" shopperName="Ann" />);
  expect(screen.queryByText(/no verified transaction recorded/)).not.toBeInTheDocument();
  view.rerender(<IssueConversation messages={messages} viewer="SHOPPER" shopperName="Ann" hasVerifiedRefunds />);
  expect(screen.getByText(/Check the order’s refund records/)).toBeInTheDocument();
});
