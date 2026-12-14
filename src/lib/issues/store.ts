import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { parseMessage, parseOutcome, parseReason } from './parse';
import {
  MESSAGES, MESSAGE_LIMIT, autoCloseAt, issueWindowOpen,
  type IssueCloseReasonName, type IssueEventName, type IssueOutcomeName, type IssueReasonName, type IssueStatusName,
} from './rules';

// Server data layer for order issues. Every write runs in one transaction that locks the order row, saves any lapsed
// auto-close, then makes a conditional (status-checked) update before writing its message row, so two requests racing
// on the same issue cannot both apply and a stale tab gets a 409 with nothing written.

export type Viewer = 'SHOPPER' | 'OWNER';

export interface IssueMessageView {
  id: string;
  author: 'SHOPPER' | 'STORE' | 'SYSTEM';
  event: IssueEventName | null;
  outcome: IssueOutcomeName | null;
  body: string;
  createdAt: string;
}

export interface IssueView {
  id: string;
  reason: IssueReasonName;
  status: IssueStatusName;
  closeReason: IssueCloseReasonName | null;
  outcome: IssueOutcomeName | null;
  openedAt: string;
  proposedAt: string | null;
  closedAt: string | null;
  // The viewer's unread flag as it was before this view.
  unread: boolean;
  messages: IssueMessageView[];
}

export interface IssueThread {
  // Newest issue first.
  issues: IssueView[];
  // Within the window and no non-closed issue.
  canOpen: boolean;
  // The name given at checkout (Order.name); the UI decides whether to show it.
  shopperName: string;
}

export interface ShopperIssueKey { accountId: string; storeId: string; number: number }
// `storeId` is a store the caller has verified the session wallet owns.
export interface OwnerIssueKey { storeId: string; number: number }
export type ShopperAnswer = 'confirm' | 'reopen' | 'withdraw';

export const ISSUE_CHANGED = MESSAGES.issueChanged;

const MAX_ORDER_NUMBER = 2_147_483_647;
const DAY_MS = 24 * 60 * 60 * 1000;

type Tx = Prisma.TransactionClient;
type OrderKey = { kind: 'SHOPPER'; key: ShopperIssueKey } | { kind: 'OWNER'; key: OwnerIssueKey };
interface OrderRow {
  id: string; storeId: string; accountId: string; name: string;
  status: 'PENDING' | 'FULFILLED' | 'CANCELLED'; statusChangedAt: Date | null; updatedAt: Date;
}
interface IssueRow {
  id: string; reason: IssueReasonName; status: IssueStatusName; closeReason: IssueCloseReasonName | null; outcome: IssueOutcomeName | null;
  openedAt: Date; firstStoreReplyAt: Date | null; proposedAt: Date | null; autoCloseAt: Date | null; closedAt: Date | null;
  shopperUnread: boolean; ownerUnread: boolean;
}
interface MessageRow {
  id: string; author: 'SHOPPER' | 'STORE' | 'SYSTEM'; event: IssueEventName | null; outcome: IssueOutcomeName | null; body: string; createdAt: Date;
}

const ORDER_SELECT = { id: true, storeId: true, accountId: true, name: true, status: true, statusChangedAt: true, updatedAt: true } as const;

function checkNumber(number: number): void {
  if (!Number.isInteger(number) || number < 1 || number > MAX_ORDER_NUMBER) throw new ApiError(404, 'Order not found');
}

// The shopper may only reach their own order in this store; the owner only an order of their own store.
async function findOrder(tx: Tx, order: OrderKey): Promise<OrderRow> {
  const where: Prisma.OrderWhereInput = order.kind === 'SHOPPER'
    ? { storeId: order.key.storeId, accountId: order.key.accountId, number: order.key.number }
    : { number: order.key.number, storeId: order.key.storeId };
  const row = await tx.order.findFirst({ where, select: ORDER_SELECT });
  if (!row) throw new ApiError(404, 'Order not found');
  return row;
}

// Serializes every issue read and write on one order (two opens at once give one issue and one 409).
async function lockOrder(tx: Tx, orderId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
}

function lapsed(issue: { status: IssueStatusName; autoCloseAt: Date | null }, now: Date): boolean {
  return issue.status === 'PROPOSED' && issue.autoCloseAt !== null && issue.autoCloseAt.getTime() <= now.getTime();
}

// Saves the automatic close of every PROPOSED issue whose autoCloseAt has passed. It closes as of autoCloseAt (when it
// lapsed, not when it was noticed) and sets neither unread flag. The conditional update means two saves write one row.
async function closeLapsedIn(tx: Tx, where: { storeId: string; accountId?: string; orderId?: string }, now: Date): Promise<void> {
  const due = await tx.orderIssue.findMany({
    where: { ...where, status: 'PROPOSED', autoCloseAt: { lte: now } },
    select: { id: true, autoCloseAt: true },
  });
  for (const issue of due) {
    const closedAt = issue.autoCloseAt ?? now;
    const changed = await tx.orderIssue.updateMany({
      where: { id: issue.id, status: 'PROPOSED', autoCloseAt: { lte: now } },
      data: { status: 'CLOSED', closeReason: 'UNCONFIRMED', closedAt },
    });
    if (changed.count === 1) {
      await tx.orderIssueMessage.create({ data: { issueId: issue.id, author: 'SYSTEM', event: 'AUTO_CLOSED', body: '', createdAt: closedAt } });
    }
  }
}

export async function closeLapsedIssues(where: { storeId: string; accountId?: string; orderId?: string }, now: Date): Promise<void> {
  await prisma.$transaction((tx) => closeLapsedIn(tx, where, now));
}

const NON_CLOSED = ['OPEN', 'PROPOSED'] as const;

// A PROPOSED issue past its autoCloseAt is already closed as far as a count or alert is concerned. It is only computed
// here, never saved: the polls and counts must not write.
const notLapsed = (now: Date): Prisma.OrderIssueWhereInput => ({ NOT: { status: 'PROPOSED', autoCloseAt: { lte: now } } });

// True when the shopper has something to look at in this store: a store reply they have not read, or a resolution to answer.
export async function shopperIssueAlert(accountId: string, storeId: string, now: Date): Promise<boolean> {
  const n = await prisma.orderIssue.count({
    where: { accountId, storeId, status: { in: [...NON_CLOSED] }, ...notLapsed(now), OR: [{ shopperUnread: true }, { status: 'PROPOSED' }] },
  });
  return n > 0;
}

// The store's issue numbers: `open` are non-closed issues, `unread` those with a shopper message the owner has not read.
// `storeId` is a store the caller has verified the session wallet owns.
export async function ownerIssueCounts(storeId: string, now: Date): Promise<{ unread: number; open: number }> {
  const where: Prisma.OrderIssueWhereInput = { storeId, status: { in: [...NON_CLOSED] }, ...notLapsed(now) };
  const [open, unread] = await Promise.all([
    prisma.orderIssue.count({ where }),
    prisma.orderIssue.count({ where: { ...where, ownerUnread: true } }),
  ]);
  return { unread, open };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function messageView(m: MessageRow): IssueMessageView {
  return { id: m.id, author: m.author, event: m.event, outcome: m.outcome, body: m.body, createdAt: m.createdAt.toISOString() };
}

// A lapsed proposal not saved yet (a read without saving) is shown as it will be saved.
function issueView(issue: IssueRow & { messages: MessageRow[] }, unread: boolean, now: Date): IssueView {
  const messages = issue.messages.map(messageView);
  let { status, closeReason, closedAt } = issue;
  if (lapsed(issue, now) && issue.autoCloseAt) {
    status = 'CLOSED';
    closeReason = 'UNCONFIRMED';
    closedAt = issue.autoCloseAt;
    messages.push({ id: `${issue.id}-auto-closed`, author: 'SYSTEM', event: 'AUTO_CLOSED', outcome: null, body: '', createdAt: issue.autoCloseAt.toISOString() });
  }
  return {
    id: issue.id, reason: issue.reason, status, closeReason, outcome: issue.outcome,
    openedAt: issue.openedAt.toISOString(), proposedAt: iso(issue.proposedAt), closedAt: iso(closedAt), unread, messages,
  };
}

// Newest issue first, each with its messages oldest first.
async function thread(tx: Tx, order: OrderRow, viewer: Viewer, now: Date, unreadBefore?: Map<string, boolean>): Promise<IssueThread> {
  const rows = await tx.orderIssue.findMany({
    where: { orderId: order.id },
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
  });
  const issues = rows.map((row) => {
    const flag = viewer === 'SHOPPER' ? row.shopperUnread : row.ownerUnread;
    return issueView(row, unreadBefore?.get(row.id) ?? flag, now);
  });
  const canOpen = issueWindowOpen(order, now) && issues.every((i) => i.status === 'CLOSED');
  return { issues, canOpen, shopperName: order.name };
}

// A person's view: (if saving) saves lapsed auto-closes, then marks every issue of the order read for the viewer, then
// reads the messages, all in one transaction under the order lock. Clearing the flag before reading means a message
// written meanwhile is either in this read or sets the flag again; it is never lost as read-but-unseen.
async function readIssues(order: OrderKey, now: Date, save: boolean): Promise<IssueThread> {
  checkNumber(order.key.number);
  const viewer: Viewer = order.kind;
  return prisma.$transaction(async (tx) => {
    const row = await findOrder(tx, order);
    await lockOrder(tx, row.id);
    if (save) await closeLapsedIn(tx, { storeId: row.storeId, orderId: row.id }, now);
    const before = await tx.orderIssue.findMany({ where: { orderId: row.id }, select: { id: true, shopperUnread: true, ownerUnread: true } });
    const unreadBefore = new Map(before.map((i) => [i.id, viewer === 'SHOPPER' ? i.shopperUnread : i.ownerUnread]));
    await tx.orderIssue.updateMany({
      where: { orderId: row.id, storeId: row.storeId },
      data: viewer === 'SHOPPER' ? { shopperUnread: false, shopperLastReadAt: now } : { ownerUnread: false, ownerLastReadAt: now },
    });
    return thread(tx, row, viewer, now, unreadBefore);
  });
}

// A write: the order (404 if not the caller's), its lock, any lapsed auto-close saved, then the action; returns the fresh thread.
async function write(order: OrderKey, now: Date, act: (tx: Tx, row: OrderRow) => Promise<void>): Promise<IssueThread> {
  checkNumber(order.key.number);
  return prisma.$transaction(async (tx) => {
    const row = await findOrder(tx, order);
    await lockOrder(tx, row.id);
    await closeLapsedIn(tx, { storeId: row.storeId, orderId: row.id }, now);
    await act(tx, row);
    return thread(tx, row, order.kind, now);
  });
}

async function activeIssue(tx: Tx, orderId: string): Promise<IssueRow | null> {
  return tx.orderIssue.findFirst({ where: { orderId, status: { not: 'CLOSED' } }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }] });
}

async function requireActive(tx: Tx, orderId: string): Promise<IssueRow> {
  const issue = await activeIssue(tx, orderId);
  if (!issue) throw new ApiError(409, ISSUE_CHANGED);
  return issue;
}

// The transition: applies only while the issue is still in the status it was read in.
async function transition(tx: Tx, issue: IssueRow, data: Prisma.OrderIssueUpdateManyMutationInput, from: IssueStatusName = issue.status): Promise<void> {
  const changed = await tx.orderIssue.updateMany({ where: { id: issue.id, status: from }, data });
  if (changed.count !== 1) throw new ApiError(409, ISSUE_CHANGED);
}

// 30 text messages (opening counts; event lines do not) per account per store in any rolling 24 hours.
async function checkLimit(tx: Tx, order: OrderRow, now: Date): Promise<void> {
  const sent = await tx.orderIssueMessage.count({
    where: {
      author: 'SHOPPER', event: null, createdAt: { gt: new Date(now.getTime() - DAY_MS) },
      issue: { storeId: order.storeId, accountId: order.accountId },
    },
  });
  if (sent >= MESSAGE_LIMIT) throw new ApiError(429, MESSAGES.tooManyMessages);
}

// ----- Shopper side -----

export function readShopperIssues(key: ShopperIssueKey, now: Date, options: { save: boolean }): Promise<IssueThread> {
  return readIssues({ kind: 'SHOPPER', key }, now, options.save);
}

export async function openIssue(key: ShopperIssueKey, input: { reason: unknown; body: unknown }, now: Date): Promise<IssueThread> {
  const reason = parseReason(input.reason);
  const body = parseMessage(input.body);
  return write({ kind: 'SHOPPER', key }, now, async (tx, order) => {
    if (await activeIssue(tx, order.id)) throw new ApiError(409, MESSAGES.alreadyOpen);
    if (!issueWindowOpen(order, now)) throw new ApiError(409, MESSAGES.windowClosed);
    await checkLimit(tx, order, now);
    const issue = await tx.orderIssue.create({
      data: { orderId: order.id, storeId: order.storeId, accountId: order.accountId, reason, status: 'OPEN', openedAt: now, ownerUnread: true },
    });
    await tx.orderIssueMessage.create({ data: { issueId: issue.id, author: 'SHOPPER', body, createdAt: now } });
  });
}

// A message while PROPOSED keeps the proposal but restarts its 7-day clock from this message.
export async function shopperMessage(key: ShopperIssueKey, input: unknown, now: Date): Promise<IssueThread> {
  const body = parseMessage(input);
  return write({ kind: 'SHOPPER', key }, now, async (tx, order) => {
    const issue = await requireActive(tx, order.id);
    await checkLimit(tx, order, now);
    const data: Prisma.OrderIssueUpdateManyMutationInput = { ownerUnread: true };
    if (issue.status === 'PROPOSED' && issue.proposedAt) data.autoCloseAt = autoCloseAt(issue.proposedAt, now);
    await transition(tx, issue, data);
    await tx.orderIssueMessage.create({ data: { issueId: issue.id, author: 'SHOPPER', body, createdAt: now } });
  });
}

export async function shopperAnswer(key: ShopperIssueKey, answer: ShopperAnswer, now: Date): Promise<IssueThread> {
  return write({ kind: 'SHOPPER', key }, now, async (tx, order) => {
    const issue = await requireActive(tx, order.id);
    let event: IssueEventName;
    if (answer === 'confirm') {
      if (issue.status !== 'PROPOSED') throw new ApiError(409, ISSUE_CHANGED);
      await transition(tx, issue, { status: 'CLOSED', closeReason: 'CONFIRMED', closedAt: now, ownerUnread: true });
      event = 'CONFIRMED';
    } else if (answer === 'reopen') {
      if (issue.status !== 'PROPOSED') throw new ApiError(409, ISSUE_CHANGED);
      // The outcome and proposedAt stay as history.
      await transition(tx, issue, { status: 'OPEN', closeReason: null, autoCloseAt: null, reopenCount: { increment: 1 }, ownerUnread: true });
      event = 'REOPENED';
    } else if (answer === 'withdraw') {
      await transition(tx, issue, { status: 'CLOSED', closeReason: 'WITHDRAWN', closedAt: now, ownerUnread: true });
      event = 'WITHDRAWN';
    } else {
      // Routes parse the answer; anything else never falls through to a withdrawal.
      throw new ApiError(400, MESSAGES.chooseAnswer);
    }
    await tx.orderIssueMessage.create({ data: { issueId: issue.id, author: 'SHOPPER', event, body: '', createdAt: now } });
  });
}

// ----- Owner side (not limited) -----

export function readOwnerIssues(key: OwnerIssueKey, now: Date, options: { save: boolean }): Promise<IssueThread> {
  return readIssues({ kind: 'OWNER', key }, now, options.save);
}

export async function ownerMessage(key: OwnerIssueKey, input: unknown, now: Date): Promise<IssueThread> {
  const body = parseMessage(input);
  return write({ kind: 'OWNER', key }, now, async (tx, order) => {
    const issue = await requireActive(tx, order.id);
    await transition(tx, issue, { shopperUnread: true, ...(issue.firstStoreReplyAt ? {} : { firstStoreReplyAt: now }) });
    await tx.orderIssueMessage.create({ data: { issueId: issue.id, author: 'STORE', body, createdAt: now } });
  });
}

// A proposal is a store reply too, so it sets firstStoreReplyAt if nothing did before.
export async function proposeResolution(key: OwnerIssueKey, input: { outcome: unknown; body: unknown }, now: Date): Promise<IssueThread> {
  const outcome = parseOutcome(input.outcome);
  const body = parseMessage(input.body);
  return write({ kind: 'OWNER', key }, now, async (tx, order) => {
    const issue = await requireActive(tx, order.id);
    if (issue.status !== 'OPEN') throw new ApiError(409, ISSUE_CHANGED);
    await transition(tx, issue, {
      status: 'PROPOSED', outcome, proposedAt: now, autoCloseAt: autoCloseAt(now, null), shopperUnread: true,
      ...(issue.firstStoreReplyAt ? {} : { firstStoreReplyAt: now }),
    });
    await tx.orderIssueMessage.create({ data: { issueId: issue.id, author: 'STORE', event: 'PROPOSED', outcome, body, createdAt: now } });
  });
}
