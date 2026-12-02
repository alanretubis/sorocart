// Client-safe rules for order issues: no Prisma, no next/server. Server-side parsing lives in parse.ts.

export type IssueReasonName = 'NOT_ARRIVED' | 'WRONG_OR_DAMAGED' | 'PAYMENT' | 'REFUND' | 'OTHER';
export type IssueOutcomeName = 'REFUNDED' | 'REPLACED' | 'EXPLAINED' | 'OTHER';
export type IssueStatusName = 'OPEN' | 'PROPOSED' | 'CLOSED';
export type IssueCloseReasonName = 'CONFIRMED' | 'UNCONFIRMED' | 'WITHDRAWN';
export type IssueEventName = 'PROPOSED' | 'CONFIRMED' | 'REOPENED' | 'WITHDRAWN' | 'AUTO_CLOSED';
export type IssueAuthorName = 'SHOPPER' | 'STORE' | 'SYSTEM';
export type IssueViewer = 'SHOPPER' | 'OWNER';
type OrderStatusName = 'PENDING' | 'FULFILLED' | 'CANCELLED';

export const REASONS: { value: IssueReasonName; label: string }[] = [
  { value: 'NOT_ARRIVED', label: "Didn't arrive" },
  { value: 'WRONG_OR_DAMAGED', label: 'Wrong or damaged item' },
  { value: 'PAYMENT', label: 'Payment problem' },
  { value: 'REFUND', label: 'Refund' },
  { value: 'OTHER', label: 'Something else' },
];

export const OUTCOMES: { value: IssueOutcomeName; label: string }[] = [
  { value: 'REFUNDED', label: 'Refund reported by store' },
  { value: 'REPLACED', label: 'Replaced or re-sent' },
  { value: 'EXPLAINED', label: 'Explained, no change' },
  { value: 'OTHER', label: 'Other' },
];

export const ISSUE_WINDOW_DAYS = 15;
export const AUTO_CLOSE_DAYS = 7;
export const MESSAGE_LIMIT = 30;
export const MESSAGE_MAX = 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

export const MESSAGES = {
  writeMessage: 'Write a message.',
  messageTooLong: 'Keep your message under 1,000 characters.',
  chooseReason: 'Choose what went wrong.',
  chooseOutcome: 'Choose an outcome.',
  windowClosed: 'Problems with this order can no longer be raised here.',
  alreadyOpen: 'This order already has an open issue.',
  issueChanged: 'This issue has changed. Reload to see the latest.',
  chooseAnswer: 'Choose an answer.',
  tooManyMessages: "You've sent a lot of messages today. Please try again tomorrow.",
} as const;

// Open while PENDING, or until 15 days after the order's last status change (updatedAt for orders that never recorded one).
export function issueWindowOpen(order: { status: OrderStatusName; statusChangedAt: Date | null; updatedAt: Date }, now: Date): boolean {
  if (order.status === 'PENDING') return true;
  const base = order.statusChangedAt ?? order.updatedAt;
  return now.getTime() < base.getTime() + ISSUE_WINDOW_DAYS * DAY_MS;
}

// 7 days after the later of the proposal and the shopper's last text message.
export function autoCloseAt(proposedAt: Date, lastShopperMessageAt: Date | null): Date {
  const from = lastShopperMessageAt && lastShopperMessageAt.getTime() > proposedAt.getTime() ? lastShopperMessageAt : proposedAt;
  return new Date(from.getTime() + AUTO_CLOSE_DAYS * DAY_MS);
}

export function statusLabel(status: IssueStatusName, closeReason: IssueCloseReasonName | null): string {
  if (status === 'OPEN') return 'Open';
  if (status === 'PROPOSED') return 'Marked resolved';
  if (closeReason === 'CONFIRMED') return 'Resolved';
  if (closeReason === 'UNCONFIRMED') return 'Closed, unconfirmed';
  if (closeReason === 'WITHDRAWN') return 'Withdrawn';
  return 'Closed';
}

export function eventLine(event: IssueEventName, outcome: IssueOutcomeName | null, viewer: IssueViewer): string {
  const owner = viewer === 'OWNER';
  switch (event) {
    case 'PROPOSED': {
      const label = OUTCOMES.find((o) => o.value === (outcome ?? 'OTHER'))?.label ?? 'Other';
      return `${owner ? 'You' : 'The store'} marked this resolved: ${label}`;
    }
    case 'CONFIRMED': return owner ? 'The shopper said this fixed it' : 'You said this fixed it';
    case 'REOPENED': return owner ? 'The shopper reopened this: not fixed' : 'Reopened: not fixed';
    case 'WITHDRAWN': return owner ? 'The shopper withdrew this issue' : 'You withdrew this issue';
    case 'AUTO_CLOSED': return `Closed automatically after ${AUTO_CLOSE_DAYS} days`;
  }
}

export function authorName(author: IssueAuthorName, viewer: IssueViewer, shopperName: string): string {
  if (author === 'SYSTEM') return 'SoroCart';
  if (author === 'SHOPPER') return viewer === 'SHOPPER' ? 'You' : shopperName;
  return viewer === 'OWNER' ? 'You' : 'Store';
}

export function historyBadge(issue: { status: IssueStatusName; shopperUnread: boolean } | null): string | null {
  if (!issue || issue.status === 'CLOSED') return null;
  if (issue.status === 'PROPOSED') return 'Issue · awaiting your answer';
  return issue.shopperUnread ? 'Issue · new reply' : 'Issue open';
}
