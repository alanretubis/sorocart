/** @jest-environment node */
import {
  ISSUE_CHANGED, closeLapsedIssues, openIssue, ownerIssueCounts, ownerMessage, proposeResolution, readOwnerIssues, readShopperIssues, shopperAnswer, shopperIssueAlert, shopperMessage,
} from '@/lib/issues/store';
import { MESSAGES } from '@/lib/issues/rules';
import { createFakeIssueDb, type FakeIssueDb } from './fakeIssueDb';

jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeIssueDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

let db: FakeIssueDb;
const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-11-19T12:00:00Z');
const at = (ms: number) => new Date(now.getTime() + ms);
const shopper = { accountId: 'acc-1', storeId: 'st-a', number: 1 };
const owner = { storeId: 'st-a', number: 1 };
type Order = ReturnType<FakeIssueDb['addOrder']>;
let order: Order;

const rejects = async (p: Promise<unknown>, status: number, message?: string) => {
  const error = await p.then(() => null, (e) => e);
  expect(error).toMatchObject(message === undefined ? { status } : { status, message });
};
const issue = (id?: string) => (id ? db.issues.find((i) => i.id === id)! : db.issues[db.issues.length - 1]);
const messagesOf = (id: string) => db.messages.filter((m) => m.issueId === id);

beforeEach(() => {
  db = createFakeIssueDb();
  (globalThis as any).__fakeIssueDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  order = db.addOrder();
});

describe('openIssue', () => {
  test('creates an OPEN issue (unread for the owner) with one SHOPPER text message, and returns the thread', async () => {
    const thread = await openIssue(shopper, { reason: 'NOT_ARRIVED', body: '  Nothing came.  ' }, now);
    expect(db.issues).toHaveLength(1);
    expect(issue()).toMatchObject({ orderId: order.id, storeId: 'st-a', accountId: 'acc-1', reason: 'NOT_ARRIVED', status: 'OPEN', ownerUnread: true, shopperUnread: false, openedAt: now });
    expect(messagesOf(issue().id)).toEqual([expect.objectContaining({ author: 'SHOPPER', event: null, body: 'Nothing came.', createdAt: now })]);
    expect(thread.canOpen).toBe(false);
    expect(thread.shopperName).toBe('Ann Shopper');
    expect(thread.issues).toHaveLength(1);
    expect(thread.issues[0]).toMatchObject({ reason: 'NOT_ARRIVED', status: 'OPEN', closeReason: null, openedAt: now.toISOString(), unread: false });
    expect(thread.issues[0].messages).toEqual([{ id: expect.any(String), author: 'SHOPPER', event: null, outcome: null, body: 'Nothing came.', createdAt: now.toISOString() }]);
  });

  test('locks the order row before looking for a non-closed issue, inside one transaction (Review Focus 1)', async () => {
    await openIssue(shopper, { reason: 'OTHER', body: 'x' }, now);
    const lock = db.calls.indexOf('order-lock');
    expect(lock).toBeGreaterThan(db.calls.indexOf('tx-begin'));
    expect(lock).toBeLessThan(db.calls.indexOf('issue-find'));
    expect(db.calls.indexOf('issue-create')).toBeLessThan(db.calls.indexOf('tx-end'));
  });

  test('a second open is 409 and writes nothing; after the first is CLOSED a new one opens', async () => {
    await openIssue(shopper, { reason: 'OTHER', body: 'first' }, now);
    await rejects(openIssue(shopper, { reason: 'OTHER', body: 'second' }, now), 409, MESSAGES.alreadyOpen);
    expect(db.issues).toHaveLength(1);
    expect(db.messages).toHaveLength(1);
    issue().status = 'CLOSED';
    issue().closeReason = 'WITHDRAWN';
    const thread = await openIssue(shopper, { reason: 'REFUND', body: 'again' }, at(1000));
    expect(db.issues).toHaveLength(2);
    expect(thread.issues.map((i) => i.reason)).toEqual(['REFUND', 'OTHER']);
  });

  test('a PROPOSED issue also blocks a new one', async () => {
    db.addIssue(order, { status: 'PROPOSED', proposedAt: at(-DAY), autoCloseAt: at(6 * DAY) });
    await rejects(openIssue(shopper, { reason: 'OTHER', body: 'x' }, now), 409, MESSAGES.alreadyOpen);
  });

  test('outside the window is 409 with the window message; inside it opens', async () => {
    order.status = 'FULFILLED';
    order.statusChangedAt = at(-15 * DAY);
    await rejects(openIssue(shopper, { reason: 'OTHER', body: 'x' }, now), 409, MESSAGES.windowClosed);
    expect(db.issues).toHaveLength(0);
    order.statusChangedAt = at(-15 * DAY + 1000);
    await openIssue(shopper, { reason: 'OTHER', body: 'x' }, now);
    expect(db.issues).toHaveLength(1);
  });

  test("another account's order, another store's or an unknown number is 404 and writes nothing", async () => {
    await rejects(openIssue({ ...shopper, accountId: 'acc-2' }, { reason: 'OTHER', body: 'x' }, now), 404, 'Order not found');
    await rejects(openIssue({ ...shopper, storeId: 'st-b' }, { reason: 'OTHER', body: 'x' }, now), 404, 'Order not found');
    await rejects(openIssue({ ...shopper, number: 2 }, { reason: 'OTHER', body: 'x' }, now), 404, 'Order not found');
    expect(db.issues).toHaveLength(0);
  });

  test.each([[0], [-1], [1.5], [NaN], [2 ** 31]])('number %p is a 404 without touching the database', async (number) => {
    await rejects(openIssue({ ...shopper, number }, { reason: 'OTHER', body: 'x' }, now), 404, 'Order not found');
    expect(db.calls).toEqual([]);
  });

  test('a bad reason or message is 400', async () => {
    await rejects(openIssue(shopper, { reason: 'NOPE', body: 'x' }, now), 400, MESSAGES.chooseReason);
    await rejects(openIssue(shopper, { reason: 'OTHER', body: '   ' }, now), 400, MESSAGES.writeMessage);
    expect(db.issues).toHaveLength(0);
  });

  test('the 31st text message in 24 h is 429; events, older rows and another store do not count', async () => {
    const old = db.addOrder({ number: 2 });
    const past = db.addIssue(old, { status: 'CLOSED', closeReason: 'WITHDRAWN' });
    for (let i = 0; i < 29; i++) db.addMessage(past, { createdAt: at(-23 * 60 * 60 * 1000) });
    db.addMessage(past, { event: 'WITHDRAWN', createdAt: at(-60 * 1000) });
    db.addMessage(past, { createdAt: at(-25 * 60 * 60 * 1000) });
    db.addMessage(past, { author: 'STORE', createdAt: at(-60 * 1000) });
    const elsewhere = db.addIssue(db.addOrder({ storeId: 'st-b', number: 1 }), { status: 'CLOSED' });
    for (let i = 0; i < 5; i++) db.addMessage(elsewhere, { createdAt: at(-60 * 1000) });
    // 29 counted: the 30th (this open) is allowed.
    await openIssue(shopper, { reason: 'OTHER', body: 'thirtieth' }, now);
    await rejects(shopperMessage(shopper, 'thirty-first', now), 429, MESSAGES.tooManyMessages);
    expect(messagesOf(issue().id)).toHaveLength(1);
  });

  test('the limit applies to opening too', async () => {
    const past = db.addIssue(db.addOrder({ number: 2 }), { status: 'CLOSED' });
    for (let i = 0; i < 30; i++) db.addMessage(past, { createdAt: at(-60 * 1000) });
    await rejects(openIssue(shopper, { reason: 'OTHER', body: 'x' }, now), 429, MESSAGES.tooManyMessages);
    expect(db.issues).toHaveLength(1);
  });
});

describe('shopperMessage', () => {
  test('on OPEN adds a SHOPPER message and sets ownerUnread', async () => {
    const iss = db.addIssue(order);
    const thread = await shopperMessage(shopper, 'More detail', now);
    expect(iss.ownerUnread).toBe(true);
    expect(iss.status).toBe('OPEN');
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'SHOPPER', event: null, body: 'More detail', createdAt: now })]);
    expect(thread.issues[0].messages.map((m) => m.body)).toEqual(['More detail']);
  });

  test('on PROPOSED keeps PROPOSED, sets ownerUnread and moves autoCloseAt to 7 days after the message (Review Focus 3)', async () => {
    const iss = db.addIssue(order, { status: 'PROPOSED', outcome: 'REFUNDED', proposedAt: at(-2 * DAY), autoCloseAt: at(5 * DAY) });
    await shopperMessage(shopper, 'thanks', now);
    expect(iss).toMatchObject({ status: 'PROPOSED', ownerUnread: true, autoCloseAt: at(7 * DAY), outcome: 'REFUNDED' });
  });

  test('on CLOSED is 409 and writes no row (Review Focus 4)', async () => {
    db.addIssue(order, { status: 'CLOSED', closeReason: 'CONFIRMED' });
    await rejects(shopperMessage(shopper, 'stale tab', now), 409, ISSUE_CHANGED);
    expect(db.messages).toHaveLength(0);
  });

  test('with no issue at all is 409', async () => {
    await rejects(shopperMessage(shopper, 'x', now), 409, ISSUE_CHANGED);
  });

  test("another account's order is 404", async () => {
    db.addIssue(order);
    await rejects(shopperMessage({ ...shopper, accountId: 'acc-2' }, 'x', now), 404, 'Order not found');
    expect(db.messages).toHaveLength(0);
  });

  test('a conditional update that matches no row (a rival changed the status) is 409 and writes nothing', async () => {
    const iss = db.addIssue(order);
    const real = db.prisma.orderIssue.updateMany;
    db.prisma.orderIssue.updateMany = async () => ({ count: 0 });
    await rejects(shopperMessage(shopper, 'x', now), 409, ISSUE_CHANGED);
    db.prisma.orderIssue.updateMany = real;
    expect(db.messages).toHaveLength(0);
    expect(iss.ownerUnread).toBe(false);
  });

  test('on a PROPOSED issue whose autoCloseAt has passed is 409: it is saved closed first (R2)', async () => {
    const iss = db.addIssue(order, { status: 'PROPOSED', outcome: 'EXPLAINED', proposedAt: at(-8 * DAY), autoCloseAt: at(-DAY) });
    await rejects(shopperMessage(shopper, 'late', now), 409, ISSUE_CHANGED);
    // The 409 rolls the whole transaction back, the auto-close included; the next view saves it.
    expect(iss.status).toBe('PROPOSED');
    expect(db.messages).toHaveLength(0);
  });
});

describe('ownerMessage', () => {
  test('adds a STORE message, sets shopperUnread and firstStoreReplyAt once', async () => {
    const iss = db.addIssue(order);
    const thread = await ownerMessage(owner, 'Sorry!', now);
    expect(iss).toMatchObject({ shopperUnread: true, firstStoreReplyAt: now, ownerUnread: false });
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'STORE', event: null, body: 'Sorry!', createdAt: now })]);
    expect(thread.shopperName).toBe('Ann Shopper');
    await ownerMessage(owner, 'Again', at(1000));
    expect(iss.firstStoreReplyAt).toEqual(now);
  });

  test('is unlimited: 31 messages in a day pass', async () => {
    db.addIssue(order);
    for (let i = 0; i < 31; i++) await ownerMessage(owner, `m${i}`, at(i * 1000));
    expect(db.messages).toHaveLength(31);
    expect(db.calls).not.toContain('message-count');
  });

  test('on CLOSED is 409 and writes nothing', async () => {
    db.addIssue(order, { status: 'CLOSED', closeReason: 'WITHDRAWN' });
    await rejects(ownerMessage(owner, 'x', now), 409, ISSUE_CHANGED);
    expect(db.messages).toHaveLength(0);
  });

  test("another store's owner gets 404", async () => {
    db.addIssue(order);
    await rejects(ownerMessage({ storeId: 'st-b', number: 1 }, 'x', now), 404, 'Order not found');
    expect(db.messages).toHaveLength(0);
  });
});

describe('proposeResolution', () => {
  test('OPEN → PROPOSED with outcome, proposedAt, autoCloseAt = now + 7d, one STORE PROPOSED row, shopperUnread', async () => {
    const iss = db.addIssue(order);
    const thread = await proposeResolution(owner, { outcome: 'REFUNDED', body: 'Refunded in full.' }, now);
    expect(iss).toMatchObject({ status: 'PROPOSED', outcome: 'REFUNDED', proposedAt: now, autoCloseAt: at(7 * DAY), shopperUnread: true, ownerUnread: false, firstStoreReplyAt: now });
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'STORE', event: 'PROPOSED', outcome: 'REFUNDED', body: 'Refunded in full.', createdAt: now })]);
    expect(thread.issues[0]).toMatchObject({ status: 'PROPOSED', outcome: 'REFUNDED', proposedAt: now.toISOString() });
  });

  test('keeps an earlier firstStoreReplyAt', async () => {
    const iss = db.addIssue(order, { firstStoreReplyAt: at(-DAY) });
    await proposeResolution(owner, { outcome: 'EXPLAINED', body: 'x' }, now);
    expect(iss.firstStoreReplyAt).toEqual(at(-DAY));
  });

  test('an empty message or a bad outcome is 400', async () => {
    db.addIssue(order);
    await rejects(proposeResolution(owner, { outcome: 'REFUNDED', body: '  ' }, now), 400, MESSAGES.writeMessage);
    await rejects(proposeResolution(owner, { outcome: 'NOPE', body: 'x' }, now), 400, MESSAGES.chooseOutcome);
    expect(db.messages).toHaveLength(0);
  });

  test('already PROPOSED is 409; CLOSED is 409', async () => {
    const iss = db.addIssue(order, { status: 'PROPOSED', outcome: 'OTHER', proposedAt: at(-DAY), autoCloseAt: at(6 * DAY) });
    await rejects(proposeResolution(owner, { outcome: 'REFUNDED', body: 'x' }, now), 409, ISSUE_CHANGED);
    expect(iss.outcome).toBe('OTHER');
    iss.status = 'CLOSED';
    await rejects(proposeResolution(owner, { outcome: 'REFUNDED', body: 'x' }, now), 409, ISSUE_CHANGED);
    expect(db.messages).toHaveLength(0);
  });
});

describe('shopperAnswer', () => {
  const proposed = (over: Record<string, unknown> = {}) =>
    db.addIssue(order, { status: 'PROPOSED', outcome: 'REPLACED', proposedAt: at(-DAY), autoCloseAt: at(6 * DAY), ...over });

  test('confirm → CLOSED/CONFIRMED with closedAt, a SHOPPER CONFIRMED row and ownerUnread', async () => {
    const iss = proposed();
    await shopperAnswer(shopper, 'confirm', now);
    expect(iss).toMatchObject({ status: 'CLOSED', closeReason: 'CONFIRMED', closedAt: now, ownerUnread: true, outcome: 'REPLACED' });
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'SHOPPER', event: 'CONFIRMED', createdAt: now })]);
  });

  test('reopen → OPEN, reopenCount + 1, autoCloseAt null, keeps outcome and proposedAt, a REOPENED row and ownerUnread', async () => {
    const iss = proposed({ reopenCount: 1 });
    const thread = await shopperAnswer(shopper, 'reopen', now);
    expect(iss).toMatchObject({ status: 'OPEN', closeReason: null, reopenCount: 2, autoCloseAt: null, ownerUnread: true, outcome: 'REPLACED', proposedAt: at(-DAY) });
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'SHOPPER', event: 'REOPENED' })]);
    expect(thread.canOpen).toBe(false);
  });

  test.each([['OPEN'], ['PROPOSED']])('withdraw from %s → CLOSED/WITHDRAWN with a WITHDRAWN row and ownerUnread', async (status) => {
    const iss = proposed({ status });
    const thread = await shopperAnswer(shopper, 'withdraw', now);
    expect(iss).toMatchObject({ status: 'CLOSED', closeReason: 'WITHDRAWN', closedAt: now, ownerUnread: true });
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'SHOPPER', event: 'WITHDRAWN' })]);
    expect(thread.canOpen).toBe(true);
  });

  test.each([['confirm' as const], ['reopen' as const]])('%s on OPEN is 409 and writes nothing', async (answer) => {
    const iss = proposed({ status: 'OPEN' });
    await rejects(shopperAnswer(shopper, answer, now), 409, ISSUE_CHANGED);
    expect(iss.status).toBe('OPEN');
    expect(db.messages).toHaveLength(0);
  });

  test.each([['confirm' as const], ['reopen' as const], ['withdraw' as const]])('%s on CLOSED is 409 and writes nothing (Review Focus 4)', async (answer) => {
    const iss = proposed({ status: 'CLOSED', closeReason: 'WITHDRAWN' });
    await rejects(shopperAnswer(shopper, answer, now), 409, ISSUE_CHANGED);
    expect(iss).toMatchObject({ status: 'CLOSED', closeReason: 'WITHDRAWN', ownerUnread: false });
    expect(db.messages).toHaveLength(0);
  });

  test('confirm on a proposal whose autoCloseAt has passed is 409 (R2)', async () => {
    proposed({ autoCloseAt: at(-1) });
    await rejects(shopperAnswer(shopper, 'confirm', now), 409, ISSUE_CHANGED);
    expect(db.messages).toHaveLength(0);
  });

  test('a conditional update that matches no row is 409 and writes no event row', async () => {
    proposed();
    db.prisma.orderIssue.updateMany = async () => ({ count: 0 });
    await rejects(shopperAnswer(shopper, 'confirm', now), 409, ISSUE_CHANGED);
    expect(db.messages).toHaveLength(0);
  });

  test('an unknown answer is 400 and never withdraws', async () => {
    const iss = proposed();
    await rejects(shopperAnswer(shopper, 'nope' as 'withdraw', now), 400);
    expect(iss.status).toBe('PROPOSED');
    expect(db.messages).toHaveLength(0);
  });

  test('answers do not count toward the message limit', async () => {
    const past = db.addIssue(db.addOrder({ number: 2 }), { status: 'CLOSED' });
    for (let i = 0; i < 30; i++) db.addMessage(past, { createdAt: at(-60 * 1000) });
    const iss = proposed();
    await shopperAnswer(shopper, 'confirm', now);
    expect(iss.status).toBe('CLOSED');
  });
});

describe('auto-close', () => {
  const lapsed = () => db.addIssue(order, { status: 'PROPOSED', outcome: 'REFUNDED', proposedAt: at(-8 * DAY), autoCloseAt: at(-DAY), shopperUnread: false, ownerUnread: false });

  test('a lapsed proposal read with save: true becomes CLOSED/UNCONFIRMED with one SYSTEM AUTO_CLOSED row; no unread flag set by it', async () => {
    const iss = lapsed();
    const thread = await readShopperIssues(shopper, now, { save: true });
    expect(iss).toMatchObject({ status: 'CLOSED', closeReason: 'UNCONFIRMED', closedAt: at(-DAY), ownerUnread: false, shopperUnread: false });
    expect(messagesOf(iss.id)).toEqual([expect.objectContaining({ author: 'SYSTEM', event: 'AUTO_CLOSED', createdAt: at(-DAY) })]);
    expect(thread.issues[0]).toMatchObject({ status: 'CLOSED', closeReason: 'UNCONFIRMED', closedAt: at(-DAY).toISOString() });
    expect(thread.canOpen).toBe(true);
  });

  test('read with save: false shows it CLOSED/UNCONFIRMED but saves no close (still marks read, R1)', async () => {
    const iss = lapsed();
    const thread = await readOwnerIssues(owner, now, { save: false });
    expect(thread.issues[0]).toMatchObject({ status: 'CLOSED', closeReason: 'UNCONFIRMED', closedAt: at(-DAY).toISOString() });
    expect(thread.issues[0].messages).toEqual([expect.objectContaining({ author: 'SYSTEM', event: 'AUTO_CLOSED', createdAt: at(-DAY).toISOString() })]);
    expect(thread.canOpen).toBe(true);
    expect(iss).toMatchObject({ status: 'PROPOSED', closeReason: null, closedAt: null, ownerLastReadAt: now });
    expect(db.messages).toHaveLength(0);
  });

  test('two saves write one SYSTEM row', async () => {
    const iss = lapsed();
    await readShopperIssues(shopper, now, { save: true });
    await readOwnerIssues(owner, at(1000), { save: true });
    expect(messagesOf(iss.id).filter((m) => m.author === 'SYSTEM')).toHaveLength(1);
  });

  test('a proposal not yet due stays PROPOSED', async () => {
    const iss = db.addIssue(order, { status: 'PROPOSED', proposedAt: at(-DAY), autoCloseAt: at(1000) });
    const thread = await readShopperIssues(shopper, now, { save: true });
    expect(iss.status).toBe('PROPOSED');
    expect(thread.issues[0].status).toBe('PROPOSED');
  });

  test('closeLapsedIssues closes only the matching store / account / order', async () => {
    const mine = lapsed();
    const other = db.addOrder({ number: 2, accountId: 'acc-2' });
    const theirs = db.addIssue(other, { status: 'PROPOSED', proposedAt: at(-8 * DAY), autoCloseAt: at(-DAY) });
    const elsewhere = db.addIssue(db.addOrder({ storeId: 'st-b' }), { status: 'PROPOSED', proposedAt: at(-8 * DAY), autoCloseAt: at(-DAY) });
    await closeLapsedIssues({ storeId: 'st-a', accountId: 'acc-1' }, now);
    expect([mine.status, theirs.status, elsewhere.status]).toEqual(['CLOSED', 'PROPOSED', 'PROPOSED']);
    await closeLapsedIssues({ storeId: 'st-a', orderId: other.id }, now);
    expect([theirs.status, elsewhere.status]).toEqual(['CLOSED', 'PROPOSED']);
    await closeLapsedIssues({ storeId: 'st-b' }, now);
    expect(elsewhere.status).toBe('CLOSED');
    expect(db.messages.filter((m) => m.event === 'AUTO_CLOSED')).toHaveLength(3);
  });
});

describe('reads', () => {
  test('readShopperIssues returns unread: true, then clears shopperUnread and sets shopperLastReadAt on every issue of the order', async () => {
    const older = db.addIssue(order, { status: 'CLOSED', closeReason: 'CONFIRMED', shopperUnread: true, openedAt: at(-5 * DAY) });
    const newer = db.addIssue(order, { shopperUnread: true, ownerUnread: true, openedAt: at(-DAY) });
    const otherOrder = db.addIssue(db.addOrder({ number: 2 }), { shopperUnread: true });
    const thread = await readShopperIssues(shopper, now, { save: true });
    expect(thread.issues.map((i) => [i.id, i.unread])).toEqual([[newer.id, true], [older.id, true]]);
    expect([older, newer].map((i) => [i.shopperUnread, i.shopperLastReadAt])).toEqual([[false, now], [false, now]]);
    expect(newer.ownerUnread).toBe(true);
    expect(otherOrder.shopperUnread).toBe(true);
    const again = await readShopperIssues(shopper, at(1000), { save: true });
    expect(again.issues.map((i) => i.unread)).toEqual([false, false]);
  });

  test('the flag update is recorded before the messages are read, inside one transaction (Review Focus 2)', async () => {
    db.addIssue(order, { ownerUnread: true });
    await readOwnerIssues(owner, now, { save: true });
    const c = db.calls;
    expect(c.filter((x) => x === 'tx-begin')).toHaveLength(1);
    expect(c.indexOf('tx-begin')).toBeLessThan(c.indexOf('issue-update'));
    expect(c.indexOf('issue-update')).toBeLessThan(c.indexOf('issue-read'));
    expect(c.indexOf('issue-read')).toBeLessThan(c.indexOf('tx-end'));
  });

  test('save: false still marks read (R1)', async () => {
    const iss = db.addIssue(order, { shopperUnread: true });
    const thread = await readShopperIssues(shopper, now, { save: false });
    expect(thread.issues[0].unread).toBe(true);
    expect(iss).toMatchObject({ shopperUnread: false, shopperLastReadAt: now });
  });

  test('the owner read mirrors it: ownerUnread cleared, shopperUnread left, shopperName is Order.name', async () => {
    order.name = '<b>Ann</b>';
    const iss = db.addIssue(order, { ownerUnread: true, shopperUnread: true });
    db.addMessage(iss, { id: 'm-2', body: 'b', createdAt: at(-DAY) });
    db.addMessage(iss, { id: 'm-1', author: 'STORE', body: 'a', createdAt: at(-DAY) });
    db.addMessage(iss, { body: 'first', createdAt: at(-2 * DAY) });
    const thread = await readOwnerIssues(owner, now, { save: true });
    expect(thread.shopperName).toBe('<b>Ann</b>');
    expect(thread.issues[0].unread).toBe(true);
    expect(iss).toMatchObject({ ownerUnread: false, ownerLastReadAt: now, shopperUnread: true, shopperLastReadAt: null });
    // Oldest first; equal times by id.
    expect(thread.issues[0].messages.map((m) => m.body)).toEqual(['first', 'a', 'b']);
  });

  test('canOpen: true with no issue in the window, false outside it', async () => {
    expect((await readShopperIssues(shopper, now, { save: true })).canOpen).toBe(true);
    order.status = 'CANCELLED';
    order.statusChangedAt = null;
    order.updatedAt = at(-16 * DAY);
    const thread = await readShopperIssues(shopper, now, { save: true });
    expect(thread).toEqual({ issues: [], canOpen: false, shopperName: 'Ann Shopper' });
  });

  test("another account's order and another store's owner are 404", async () => {
    db.addIssue(order, { shopperUnread: true, ownerUnread: true });
    await rejects(readShopperIssues({ ...shopper, accountId: 'acc-2' }, now, { save: true }), 404, 'Order not found');
    await rejects(readOwnerIssues({ storeId: 'st-b', number: 1 }, now, { save: true }), 404, 'Order not found');
    expect(db.issues[0]).toMatchObject({ shopperUnread: true, ownerUnread: true });
  });
});

describe('issue counts and the shopper alert', () => {
  const proposed = (over: Record<string, unknown> = {}) => db.addIssue(order, { status: 'PROPOSED', outcome: 'REFUNDED', proposedAt: at(-DAY), autoCloseAt: at(6 * DAY), ...over });
  const other = () => db.addOrder({ number: 2 });

  test('an unread OPEN issue counts as unread and open; an unread CLOSED one counts as neither', async () => {
    db.addIssue(order, { ownerUnread: true });
    db.addIssue(other(), { status: 'CLOSED', closeReason: 'CONFIRMED', ownerUnread: true });
    expect(await ownerIssueCounts('st-a', now)).toEqual({ unread: 1, open: 1 });
  });

  test('open counts non-closed issues, read or not; unread only the unread ones', async () => {
    db.addIssue(order);
    db.addIssue(other(), { ownerUnread: true });
    expect(await ownerIssueCounts('st-a', now)).toEqual({ unread: 1, open: 2 });
  });

  test("another store's issues and a shopper-unread flag do not count for the owner", async () => {
    db.addIssue(db.addOrder({ number: 3, storeId: 'st-b' }), { ownerUnread: true });
    db.addIssue(order, { shopperUnread: true });
    expect(await ownerIssueCounts('st-a', now)).toEqual({ unread: 0, open: 1 });
    expect(await ownerIssueCounts('st-b', now)).toEqual({ unread: 1, open: 1 });
  });

  test('a lapsed PROPOSED issue is not counted in open or unread, and is not saved', async () => {
    const iss = proposed({ autoCloseAt: at(-1000), ownerUnread: true });
    expect(await ownerIssueCounts('st-a', now)).toEqual({ unread: 0, open: 0 });
    expect(iss).toMatchObject({ status: 'PROPOSED', closeReason: null, closedAt: null });
    expect(db.messages).toHaveLength(0);
  });

  test('a PROPOSED issue that has not lapsed yet counts', async () => {
    proposed({ ownerUnread: true });
    expect(await ownerIssueCounts('st-a', now)).toEqual({ unread: 1, open: 1 });
  });

  test('the alert is true for an unread OPEN issue (shopper flag) and for a live PROPOSED one', async () => {
    db.addIssue(order, { shopperUnread: true });
    expect(await shopperIssueAlert('acc-1', 'st-a', now)).toBe(true);
    db.issues.length = 0;
    proposed();
    expect(await shopperIssueAlert('acc-1', 'st-a', now)).toBe(true);
  });

  test('the alert is false for a read OPEN issue, an unread CLOSED one, a lapsed proposal, and another account or store', async () => {
    db.addIssue(order);
    db.addIssue(other(), { status: 'CLOSED', closeReason: 'WITHDRAWN', shopperUnread: true });
    db.addIssue(db.addOrder({ number: 3 }), { status: 'PROPOSED', autoCloseAt: at(-1000), shopperUnread: true });
    db.addIssue(db.addOrder({ number: 4, accountId: 'acc-2' }), { shopperUnread: true });
    db.addIssue(db.addOrder({ number: 5, storeId: 'st-b' }), { shopperUnread: true });
    expect(await shopperIssueAlert('acc-1', 'st-a', now)).toBe(false);
    expect(issue(db.issues[2].id)).toMatchObject({ status: 'PROPOSED' });
  });
});
