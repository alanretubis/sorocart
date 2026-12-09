import {
  AUTO_CLOSE_DAYS, ISSUE_WINDOW_DAYS, MESSAGE_LIMIT, MESSAGE_MAX, OUTCOMES, REASONS,
  authorName, autoCloseAt, eventLine, historyBadge, issueWindowOpen, statusLabel,
  type IssueEventName, type IssueOutcomeName,
} from '../rules';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-19T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('constants and labels', () => {
  it('has the agreed values', () => {
    expect([ISSUE_WINDOW_DAYS, AUTO_CLOSE_DAYS, MESSAGE_LIMIT, MESSAGE_MAX]).toEqual([15, 7, 30, 1000]);
    expect(REASONS.map((r) => r.label)).toEqual(["Didn't arrive", 'Wrong or damaged item', 'Payment problem', 'Refund', 'Something else']);
    expect(OUTCOMES.map((o) => o.label)).toEqual(['Refund reported by store', 'Replaced or re-sent', 'Explained, no change', 'Other']);
  });
});

describe('issueWindowOpen', () => {
  it('is open for a PENDING order however old', () => {
    expect(issueWindowOpen({ status: 'PENDING', statusChangedAt: null, updatedAt: ago(400 * DAY) }, NOW)).toBe(true);
  });
  it('closes exactly 15 days after statusChangedAt', () => {
    const open = { status: 'FULFILLED' as const, statusChangedAt: ago(15 * DAY - 60 * 60 * 1000), updatedAt: ago(1 * DAY) };
    expect(issueWindowOpen(open, NOW)).toBe(true);
    expect(issueWindowOpen({ ...open, statusChangedAt: ago(15 * DAY) }, NOW)).toBe(false);
  });
  it('falls back to updatedAt when statusChangedAt is null', () => {
    expect(issueWindowOpen({ status: 'CANCELLED', statusChangedAt: null, updatedAt: ago(16 * DAY) }, NOW)).toBe(false);
    expect(issueWindowOpen({ status: 'CANCELLED', statusChangedAt: null, updatedAt: ago(10 * DAY) }, NOW)).toBe(true);
  });
});

describe('autoCloseAt', () => {
  const p = new Date('2026-11-10T00:00:00Z');
  it('is 7 days after the proposal with no shopper message', () => expect(autoCloseAt(p, null)).toEqual(new Date(p.getTime() + 7 * DAY)));
  it('moves to 7 days after a later shopper message', () => expect(autoCloseAt(p, new Date(p.getTime() + 2 * DAY))).toEqual(new Date(p.getTime() + 9 * DAY)));
  it('ignores a shopper message before the proposal', () => expect(autoCloseAt(p, new Date(p.getTime() - 3 * DAY))).toEqual(new Date(p.getTime() + 7 * DAY)));
});

describe('statusLabel', () => {
  it.each([
    ['OPEN', null, 'Open'],
    ['PROPOSED', null, 'Marked resolved'],
    ['CLOSED', 'CONFIRMED', 'Resolved'],
    ['CLOSED', 'UNCONFIRMED', 'Closed, unconfirmed'],
    ['CLOSED', 'WITHDRAWN', 'Withdrawn'],
    ['CLOSED', null, 'Closed'],
  ] as const)('%s/%s -> %s', (s, c, label) => expect(statusLabel(s, c)).toBe(label));
});

describe('eventLine', () => {
  const cases: [IssueEventName, IssueOutcomeName | null, string, string][] = [
    ['PROPOSED', 'REFUNDED', 'The store marked this resolved: Refund reported by store', 'You marked this resolved: Refund reported by store'],
    ['PROPOSED', 'REPLACED', 'The store marked this resolved: Replaced or re-sent', 'You marked this resolved: Replaced or re-sent'],
    ['PROPOSED', null, 'The store marked this resolved: Other', 'You marked this resolved: Other'],
    ['CONFIRMED', null, 'You said this fixed it', 'The shopper said this fixed it'],
    ['REOPENED', null, 'Reopened: not fixed', 'The shopper reopened this: not fixed'],
    ['WITHDRAWN', null, 'You withdrew this issue', 'The shopper withdrew this issue'],
    ['AUTO_CLOSED', null, 'Closed automatically after 7 days', 'Closed automatically after 7 days'],
  ];
  it.each(cases)('%s %s', (event, outcome, shopper, owner) => {
    expect(eventLine(event, outcome, 'SHOPPER')).toBe(shopper);
    expect(eventLine(event, outcome, 'OWNER')).toBe(owner);
  });
});

describe('authorName', () => {
  it('names each side from the viewer', () => {
    expect(authorName('STORE', 'SHOPPER', 'Ann')).toBe('Store');
    expect(authorName('SHOPPER', 'SHOPPER', 'Ann')).toBe('You');
    expect(authorName('SHOPPER', 'OWNER', 'Ann')).toBe('Ann');
    expect(authorName('STORE', 'OWNER', 'Ann')).toBe('You');
  });
  it('names the system the same for both', () => {
    expect(authorName('SYSTEM', 'SHOPPER', 'Ann')).toBe('SoroCart');
    expect(authorName('SYSTEM', 'OWNER', 'Ann')).toBe('SoroCart');
  });
});

describe('historyBadge', () => {
  it('maps the issue to a My orders badge', () => {
    expect(historyBadge(null)).toBeNull();
    expect(historyBadge({ status: 'CLOSED', shopperUnread: true })).toBeNull();
    expect(historyBadge({ status: 'PROPOSED', shopperUnread: true })).toBe('Issue · awaiting your answer');
    expect(historyBadge({ status: 'OPEN', shopperUnread: true })).toBe('Issue · new reply');
    expect(historyBadge({ status: 'OPEN', shopperUnread: false })).toBe('Issue open');
  });
});
