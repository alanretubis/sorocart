// A small in-memory stand-in for the Prisma calls the issue store makes.
// Test-only: it lives in __tests__ and is never imported by app code.
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAY = 24 * 60 * 60 * 1000;

export function createFakeIssueDb() {
  const stores: Row[] = [
    { id: 'st-a', publicKey: 'GA' },
    { id: 'st-b', publicKey: 'GB' },
  ];
  const orders: Row[] = [];
  const issues: Row[] = [];
  const messages: Row[] = [];
  // The order of the calls (lookups, the order lock, updates, reads), so tests can check the sequence.
  const calls: string[] = [];
  let n = 0;
  let depth = 0;

  // Rollback restores the same row objects in place, so a test holding a row sees it as it was before the transaction.
  const copy = (rows: Row[]) => rows.map((r): [Row, Row] => [r, { ...r }]);
  const restore = (target: Row[], saved: [Row, Row][]) => {
    target.length = 0;
    for (const [row, before] of saved) {
      for (const k of Object.keys(row)) delete row[k];
      target.push(Object.assign(row, before));
    }
  };
  const time = (v: unknown) => (v instanceof Date ? v.getTime() : NaN);

  // The subset of Prisma's where clause the store uses on issues.
  const KNOWN = new Set(['id', 'orderId', 'storeId', 'accountId', 'status', 'autoCloseAt', 'shopperUnread', 'ownerUnread', 'store', 'NOT', 'OR']);
  const issueMatches = (i: Row, where: Row = {}): boolean => {
    // A condition the fake does not honour would let a test pass while asserting nothing, so refuse it.
    for (const k of Object.keys(where)) if (!KNOWN.has(k)) throw new Error(`fake issue db: unsupported where key ${k}`);
    if (where.id !== undefined && i.id !== where.id) return false;
    if (where.orderId !== undefined && i.orderId !== where.orderId) return false;
    if (where.storeId !== undefined && i.storeId !== where.storeId) return false;
    if (where.accountId !== undefined && i.accountId !== where.accountId) return false;
    if (where.shopperUnread !== undefined && i.shopperUnread !== where.shopperUnread) return false;
    if (where.ownerUnread !== undefined && i.ownerUnread !== where.ownerUnread) return false;
    if (typeof where.status === 'string' && i.status !== where.status) return false;
    if (where.status?.not !== undefined && i.status === where.status.not) return false;
    if (where.status?.in !== undefined && !where.status.in.includes(i.status)) return false;
    if (where.autoCloseAt?.lte !== undefined && !(i.autoCloseAt && time(i.autoCloseAt) <= time(where.autoCloseAt.lte))) return false;
    if (where.store && stores.find((s) => s.id === i.storeId)?.publicKey !== where.store.user.publicKey) return false;
    if (where.NOT && issueMatches(i, where.NOT)) return false;
    if (where.OR && !where.OR.some((w: Row) => issueMatches(i, w))) return false;
    return true;
  };
  const sortBy = (rows: Row[], orderBy: Row | Row[] | undefined) => {
    const keys = orderBy ? (Array.isArray(orderBy) ? orderBy : [orderBy]) : [];
    return [...rows].sort((a, b) => {
      for (const k of keys) {
        const [field, dir] = Object.entries(k)[0] as [string, 'asc' | 'desc'];
        const x = a[field] instanceof Date ? a[field].getTime() : a[field];
        const y = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (x < y) return dir === 'asc' ? -1 : 1;
        if (x > y) return dir === 'asc' ? 1 : -1;
      }
      return 0;
    });
  };
  const shape = (i: Row, args: Row) => {
    if (args.select) return Object.fromEntries(Object.keys(args.select).map((k) => [k, i[k]]));
    if (args.include?.messages) {
      const own = messages.filter((m) => m.issueId === i.id);
      return { ...i, messages: sortBy(own, args.include.messages.orderBy).map((m) => ({ ...m })) };
    }
    return { ...i };
  };

  const prisma = {
    // Rolls the data back if the callback throws, like a real transaction.
    $transaction: async (fn: (tx: unknown) => unknown) => {
      const snap = { orders: copy(orders), issues: copy(issues), messages: copy(messages) };
      depth++;
      calls.push('tx-begin');
      try {
        const result = await fn(prisma);
        calls.push('tx-end');
        return result;
      } catch (error) {
        restore(orders, snap.orders); restore(issues, snap.issues); restore(messages, snap.messages);
        calls.push('tx-rollback');
        throw error;
      } finally { depth--; }
    },
    // Only the order-row lock is a raw query.
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?').replace(/\s+/g, ' ').trim();
      if (sql !== 'SELECT "id" FROM "Order" WHERE "id" = ? FOR UPDATE') throw new Error(`unexpected raw query: ${sql}`);
      if (depth === 0) throw new Error('order lock outside a transaction');
      calls.push('order-lock');
      const row = orders.find((o) => o.id === values[0]);
      return row ? [{ id: row.id }] : [];
    },
    order: {
      findFirst: async ({ where }: Row) => {
        calls.push('order-find');
        // The owner key is { number, storeId }; the shopper key adds accountId.
        const row = orders.find((o) => o.number === where.number && (where.store
          ? stores.find((s) => s.id === o.storeId)?.publicKey === where.store.user.publicKey
          : o.storeId === where.storeId && (!('accountId' in where) || o.accountId === where.accountId)));
        return row ? { ...row } : null;
      },
    },
    orderIssue: {
      findFirst: async (args: Row) => {
        calls.push('issue-find');
        const hit = sortBy(issues.filter((i) => issueMatches(i, args.where)), args.orderBy)[0];
        return hit ? shape(hit, args) : null;
      },
      findMany: async (args: Row) => {
        calls.push(args.include?.messages ? 'issue-read' : 'issue-list');
        return sortBy(issues.filter((i) => issueMatches(i, args.where)), args.orderBy).map((i) => shape(i, args));
      },
      count: async ({ where }: Row) => {
        calls.push('issue-count');
        return issues.filter((i) => issueMatches(i, where)).length;
      },
      create: async ({ data }: Row) => {
        calls.push('issue-create');
        const row = {
          id: `iss-${++n}`, status: 'OPEN', closeReason: null, outcome: null, openedAt: new Date(), firstStoreReplyAt: null,
          proposedAt: null, autoCloseAt: null, closedAt: null, reopenCount: 0, shopperLastReadAt: null, ownerLastReadAt: null,
          shopperUnread: false, ownerUnread: false, ...data,
        };
        issues.push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }: Row) => {
        calls.push('issue-update');
        let count = 0;
        for (const row of issues.filter((i) => issueMatches(i, where))) {
          for (const [k, v] of Object.entries(data)) {
            row[k] = v !== null && typeof v === 'object' && 'increment' in (v as Row) ? row[k] + (v as Row).increment : v;
          }
          count++;
        }
        return { count };
      },
    },
    orderIssueMessage: {
      create: async ({ data }: Row) => {
        calls.push('message-create');
        const row = { id: `msg-${++n}`, event: null, outcome: null, body: '', createdAt: new Date(), ...data };
        messages.push(row);
        return { ...row };
      },
      count: async ({ where }: Row) => {
        calls.push('message-count');
        return messages.filter((m) => {
          const issue = issues.find((i) => i.id === m.issueId);
          return (where.author === undefined || m.author === where.author)
            && (!('event' in where) || m.event === where.event)
            && (where.createdAt?.gt === undefined || time(m.createdAt) > time(where.createdAt.gt))
            && (!where.issue || (issue && issueMatches(issue, where.issue)));
        }).length;
      },
    },
  };

  // Helpers for arranging data.
  const addOrder = (over: Row = {}): Row => {
    const row = {
      id: `ord-${++n}`, storeId: 'st-a', accountId: 'acc-1', number: 1, status: 'PENDING', name: 'Ann Shopper',
      statusChangedAt: null, updatedAt: new Date('2026-11-01T00:00:00Z'), ...over,
    };
    orders.push(row);
    return row;
  };
  const addIssue = (order: Row, over: Row = {}): Row => {
    const row = {
      id: `iss-${++n}`, orderId: order.id, storeId: order.storeId, accountId: order.accountId, reason: 'NOT_ARRIVED', status: 'OPEN',
      closeReason: null, outcome: null, openedAt: new Date('2026-11-10T00:00:00Z'), firstStoreReplyAt: null, proposedAt: null,
      autoCloseAt: null, closedAt: null, reopenCount: 0, shopperLastReadAt: null, ownerLastReadAt: null, shopperUnread: false,
      ownerUnread: false, ...over,
    };
    issues.push(row);
    return row;
  };
  const addMessage = (issue: Row, over: Row = {}): Row => {
    const row = { id: `msg-${++n}`, issueId: issue.id, author: 'SHOPPER', event: null, outcome: null, body: 'hi', createdAt: new Date('2026-11-10T00:00:00Z'), ...over };
    messages.push(row);
    return row;
  };
  return { prisma, stores, orders, issues, messages, calls, addOrder, addIssue, addMessage, DAY };
}

export type FakeIssueDb = ReturnType<typeof createFakeIssueDb>;
