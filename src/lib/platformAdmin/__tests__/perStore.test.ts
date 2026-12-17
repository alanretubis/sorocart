/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { Keypair } from '@stellar/stellar-sdk';
import { prisma } from '@/lib/db/prisma';
import { changeBilling } from '@/lib/platformAdmin/billing';
import { commissionFilter } from '@/lib/platformAdmin/commissionLedger';
import { readDashboard } from '@/lib/platformAdmin/dashboard';
import { changeStatement, previewStatement, readStatements } from '@/lib/platformAdmin/statements';

jest.mock('@/lib/db/prisma', () => {
  const model = (...names: string[]) => Object.fromEntries(names.map((name) => [name, jest.fn()]));
  const client: Record<string, unknown> = {
    store: model('findUnique', 'findFirst', 'findMany', 'count'),
    order: model('findMany'),
    heldPayment: model('updateMany', 'findUnique'),
    commissionStatement: model('findFirst', 'findUnique', 'findMany', 'create'),
    commissionStatementPayment: model('findFirst', 'create', 'updateMany', 'findUniqueOrThrow'),
    merchantCommission: model('findMany', 'count', 'groupBy'),
    commissionRefundCredit: model('findMany'),
    merchantSubscription: model('findFirst', 'findUnique', 'findMany', 'create', 'update', 'count'),
    merchantInvoice: model('findFirst', 'findUnique', 'findMany', 'create', 'updateMany', 'count'),
    merchantInvoicePayment: model('findFirst', 'findUnique', 'create', 'update'),
    merchantBillingPlan: model('findUnique', 'findMany', 'count'),
    platformBillingPolicy: model('findFirst'),
    accountSubscription: model('findUnique'),
    accountPlan: model('findMany', 'createMany'),
    platformBillingSettings: model('findUnique'),
    platformAdminAudit: model('create', 'findMany', 'count'),
  };
  client.$transaction = jest.fn((work: (tx: unknown) => unknown) => work(client));
  return { prisma: client };
});

type Mocked = Record<string, Record<string, jest.Mock>>;
const db = prisma as unknown as Mocked;

// One owner (WALLET) with two stores, s1 and s2.
const WALLET = Keypair.random().publicKey();
const STORES = [
  { id: 's1', name: 'First shop', handle: 'first-shop', user: { publicKey: WALLET } },
  { id: 's2', name: null, handle: 'second-shop', user: { publicKey: WALLET } },
];
const ACTOR = 'GADMIN';
const lastMonth = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
};

beforeEach(() => {
  for (const methods of Object.values(db)) {
    if (typeof methods === 'function') continue;
    for (const fn of Object.values(methods)) fn.mockReset();
  }
  db.store.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    STORES.find((store) => store.id === where.id) ?? null);
  db.store.findMany.mockResolvedValue(STORES);
  db.store.count.mockResolvedValue(STORES.length);
  for (const name of ['merchantBillingPlan', 'merchantSubscription', 'merchantInvoice', 'platformAdminAudit']) {
    db[name].count?.mockResolvedValue(0);
    db[name].findMany?.mockResolvedValue([]);
  }
  db.merchantCommission.count.mockResolvedValue(0);
  db.merchantCommission.findMany.mockResolvedValue([]);
  db.order.findMany.mockResolvedValue([]);
  db.merchantCommission.groupBy.mockResolvedValue([]);
  db.commissionRefundCredit.findMany.mockResolvedValue([]);
  db.platformBillingPolicy.findFirst.mockResolvedValue(null);
  db.accountSubscription.findUnique.mockResolvedValue(null);
  db.accountPlan.findMany.mockResolvedValue([]);
  db.platformBillingSettings.findUnique.mockResolvedValue({ storeLimit: 1, trialDays: 14, graceDays: 7, billingAddress: null });
  db.platformAdminAudit.create.mockResolvedValue({ id: 'audit' });
});

describe('admin store list and searches', () => {
  test('lists one row per store with its handle and owner wallet', async () => {
    const view = await readDashboard(new URLSearchParams());
    expect(view.stores.items).toEqual(STORES.map(expect.objectContaining));
    const { select } = db.store.findMany.mock.calls[0][0];
    expect(select).toMatchObject({ id: true, name: true, handle: true, user: { select: { publicKey: true } } });
  });

  test("a wallet search matches every one of that owner's stores, and also handles and names", async () => {
    await readDashboard(new URLSearchParams({ q: WALLET.toLowerCase() }));
    const { where, take } = db.store.findMany.mock.calls[0][0];
    expect(take).toBeGreaterThan(1);
    // Stores of deleted accounts are kept as records only and are not listed.
    expect(where).toEqual({ deletedAt: null, OR: [
      { name: { contains: WALLET.toLowerCase(), mode: 'insensitive' } },
      { handle: { contains: WALLET.toLowerCase() } },
      { user: { publicKey: { contains: WALLET } } },
      { user: { email: { contains: WALLET.toLowerCase() } } },
    ] });
  });

  test("an email search finds the owner's stores by the account email, case-insensitively", async () => {
    await readDashboard(new URLSearchParams({ q: ' Owner@Example.com ' }));
    const { where } = db.store.findMany.mock.calls[0][0];
    expect(where.OR).toContainEqual({ user: { email: { contains: 'owner@example.com' } } });
  });

  test('the commission ledger store filter matches name, handle and wallet', () => {
    expect(commissionFilter(new URLSearchParams({ commissionStore: 'Second-Shop' }))).toEqual({ order: { store: { OR: [
      { name: { contains: 'Second-Shop', mode: 'insensitive' } },
      { handle: { contains: 'second-shop' } },
      { user: { publicKey: { contains: 'SECOND-SHOP' } } },
    ] } } });
  });

  test("the admin statement list names each row's store id, handle and owner wallet", async () => {
    db.commissionStatement.findMany.mockResolvedValue([{
      id: 'st', assetCode: 'XLM', periodStart: new Date(), issuedAt: new Date(), payments: [],
      fees: new Prisma.Decimal(1), credits: new Prisma.Decimal(0), carried: new Prisma.Decimal(0), netAmount: new Prisma.Decimal(1),
      store: STORES[1], storeId: 's2',
    }]);
    expect(await readStatements(new URLSearchParams())).toMatchObject({
      statements: [{ storeId: 's2', storeName: null, handle: 'second-shop', wallet: WALLET }],
    });
  });
});

describe('commission statements target the storeId sent', () => {
  const base = () => ({ asset: 'XLM', month: lastMonth() });

  test('a preview that names only a wallet is refused, and no store is looked up by wallet', async () => {
    await expect(previewStatement({ ...base(), wallet: WALLET })).rejects.toMatchObject({ status: 400, message: 'Choose a store.' });
    expect(db.store.findFirst).not.toHaveBeenCalled();
  });

  test('an unknown storeId is 404', async () => {
    await expect(previewStatement({ ...base(), storeId: 'nope' })).rejects.toMatchObject({ status: 404, message: 'Store not found.' });
  });

  test("preview and issue for store 2 read and write only store 2's entries", async () => {
    const paidAt = new Date(`${lastMonth()}-10T00:00:00Z`);
    db.merchantCommission.findMany.mockResolvedValue([
      { id: 'c2', originalFee: new Prisma.Decimal('0.5'), paidAt, paidTxHash: 'h2', order: { number: 3 } },
    ]);
    db.commissionStatement.findFirst.mockResolvedValue(null);
    const draft = await previewStatement({ ...base(), storeId: 's2', wallet: Keypair.random().publicKey() });
    expect(draft).toMatchObject({ storeId: 's2', handle: 'second-shop', wallet: WALLET, netAmount: '0.5' });
    expect(db.merchantCommission.findMany.mock.calls[0][0].where).toMatchObject({ order: { storeId: 's2' } });
    expect(db.commissionStatement.findFirst.mock.calls[0][0].where).toMatchObject({ storeId: 's2' });

    db.commissionStatement.create.mockResolvedValue({ id: 'st-2', storeId: 's2', assetCode: 'XLM' });
    await changeStatement(ACTOR, { ...base(), action: 'issue', storeId: 's2', token: draft.token, reason: 'issue' });
    expect(db.commissionStatement.create.mock.calls[0][0].data).toMatchObject({ storeId: 's2' });
    expect(db.platformAdminAudit.create.mock.calls[0][0].data.details).toMatchObject({ storeId: 's2' });
  });

  test('issuing with only a wallet is refused before anything is written', async () => {
    await expect(changeStatement(ACTOR, { ...base(), action: 'issue', wallet: WALLET, token: 'x', reason: 'r' }))
      .rejects.toMatchObject({ status: 400, message: 'Choose a store.' });
    expect(db.commissionStatement.create).not.toHaveBeenCalled();
  });

  const payment = { action: 'recordPayment', id: 'st-1', amount: '0.1', reference: 'ref', receivedOn: '2026-01-01', reason: 'r' };

  test('recording a statement payment requires a storeId', async () => {
    await expect(changeStatement(ACTOR, payment)).rejects.toMatchObject({ status: 400, message: 'Choose a store.' });
    expect(db.commissionStatementPayment.create).not.toHaveBeenCalled();
  });

  test("a statement payment for store 2 cannot land on store 1's statement", async () => {
    db.commissionStatement.findFirst.mockResolvedValue(null);
    await expect(changeStatement(ACTOR, { ...payment, storeId: 's2' })).rejects.toMatchObject({ status: 404, message: 'Statement not found.' });
    expect(db.commissionStatement.findFirst.mock.calls[0][0].where).toEqual({ id: 'st-1', storeId: 's2' });
    expect(db.commissionStatementPayment.create).not.toHaveBeenCalled();
  });

  test('a statement payment records the storeId in the audit', async () => {
    db.commissionStatement.findFirst.mockResolvedValue({ id: 'st-1', storeId: 's1', assetCode: 'XLM', netAmount: new Prisma.Decimal(1), payments: [] });
    db.commissionStatementPayment.findFirst.mockResolvedValue(null);
    db.commissionStatementPayment.create.mockResolvedValue({ id: 'p1' });
    await changeStatement(ACTOR, { ...payment, storeId: 's1' });
    expect(db.platformAdminAudit.create.mock.calls[0][0].data.details).toMatchObject({ storeId: 's1', statementId: 'st-1' });
  });

  test("reversing a statement payment is scoped to the storeId's statements", async () => {
    db.commissionStatementPayment.updateMany.mockResolvedValue({ count: 0 });
    await expect(changeStatement(ACTOR, { action: 'reversePayment', id: 'p1', storeId: 's2', reason: 'r' })).rejects.toMatchObject({ status: 409 });
    expect(db.commissionStatementPayment.updateMany.mock.calls[0][0].where).toEqual({ id: 'p1', reversedAt: null, statement: { storeId: 's2' } });
  });
});

describe('subscription and invoice actions target the storeId sent', () => {
  const subscriptionsOn = () => db.platformBillingPolicy.findFirst.mockImplementation(async ({ where }: { where: { effectiveAt: { lte?: Date } } }) =>
    (where.effectiveAt.lte ? { mode: 'SUBSCRIPTIONS' } : null));
  const renewal = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

  test.each([
    ['saveSubscription', { planId: 'plan', renewalDate: renewal }],
    ['updateSubscription', { id: 'sub', status: 'PAUSED', renewalDate: '' }],
    ['issueInvoice', { id: 'sub', periodStart: '2026-01-01' }],
    ['voidInvoice', { id: 'inv' }],
    ['recordInvoicePayment', { id: 'inv', amount: '1.00', reference: 'r', receivedOn: '2026-01-01' }],
    ['reverseInvoicePayment', { id: 'pay' }],
  ])('%s naming only a wallet is refused with "Choose a store."', async (action, fields) => {
    subscriptionsOn();
    await expect(changeBilling(ACTOR, { action, ...fields, wallet: WALLET, reason: 'r' }))
      .rejects.toMatchObject({ status: 400, message: 'Choose a store.' });
    expect(db.platformAdminAudit.create).not.toHaveBeenCalled();
  });

  test('saveSubscription with an unknown storeId is 404', async () => {
    subscriptionsOn();
    db.merchantBillingPlan.findUnique.mockResolvedValue({ id: 'plan', name: 'P', priceCents: 100, cadence: 'MONTHLY', archivedAt: null });
    await expect(changeBilling(ACTOR, { action: 'saveSubscription', storeId: 'nope', planId: 'plan', renewalDate: renewal, reason: 'r' }))
      .rejects.toMatchObject({ status: 404, message: 'Store not found.' });
  });

  test('saveSubscription for store 2 creates it on store 2 and audits the storeId', async () => {
    subscriptionsOn();
    db.merchantBillingPlan.findUnique.mockResolvedValue({ id: 'plan', name: 'P', priceCents: 100, cadence: 'MONTHLY', archivedAt: null });
    db.merchantSubscription.findFirst.mockResolvedValue(null);
    db.merchantSubscription.create.mockResolvedValue({ id: 'sub-2' });
    await changeBilling(ACTOR, { action: 'saveSubscription', storeId: 's2', planId: 'plan', renewalDate: renewal, reason: 'r' });
    expect(db.merchantSubscription.create.mock.calls[0][0].data).toMatchObject({ storeId: 's2' });
    expect(db.platformAdminAudit.create.mock.calls[0][0].data.details).toMatchObject({ storeId: 's2' });
  });

  test("updateSubscription for store 2 cannot change store 1's subscription", async () => {
    db.merchantSubscription.findFirst.mockResolvedValue(null);
    await expect(changeBilling(ACTOR, { action: 'updateSubscription', storeId: 's2', id: 'sub-1', status: 'PAUSED', renewalDate: '', reason: 'r' }))
      .rejects.toMatchObject({ status: 409 });
    expect(db.merchantSubscription.findFirst.mock.calls[0][0].where).toEqual({ id: 'sub-1', storeId: 's2' });
    expect(db.merchantSubscription.update).not.toHaveBeenCalled();
  });

  test("issueInvoice for store 2 cannot invoice store 1's subscription", async () => {
    subscriptionsOn();
    db.merchantSubscription.findFirst.mockResolvedValue(null);
    await expect(changeBilling(ACTOR, { action: 'issueInvoice', storeId: 's2', id: 'sub-1', periodStart: '2026-01-01', reason: 'r' }))
      .rejects.toMatchObject({ status: 409 });
    expect(db.merchantSubscription.findFirst.mock.calls[0][0].where).toEqual({ id: 'sub-1', storeId: 's2' });
    expect(db.merchantInvoice.create).not.toHaveBeenCalled();
  });

  test("voidInvoice is scoped to the storeId's invoices and audits the storeId", async () => {
    db.merchantInvoicePayment.findFirst.mockResolvedValue(null);
    db.merchantInvoice.updateMany.mockResolvedValue({ count: 1 });
    await changeBilling(ACTOR, { action: 'voidInvoice', storeId: 's2', id: 'inv', reason: 'r' });
    expect(db.merchantInvoice.updateMany.mock.calls[0][0].where).toEqual({ id: 'inv', voidedAt: null, subscription: { storeId: 's2' } });
    expect(db.platformAdminAudit.create.mock.calls[0][0].data.details).toMatchObject({ storeId: 's2' });
  });

  test("voidInvoice for store 2 on store 1's invoice with payments is not found, and nothing is written", async () => {
    // Store 1's invoice has an active payment, but none is visible through store 2's scope.
    db.merchantInvoicePayment.findFirst.mockImplementation(async ({ where }: { where: { invoice?: { subscription: { storeId: string } } } }) =>
      (where.invoice?.subscription.storeId === 's1' || !where.invoice ? { id: 'pay-1' } : null));
    db.merchantInvoice.updateMany.mockResolvedValue({ count: 0 });
    await expect(changeBilling(ACTOR, { action: 'voidInvoice', storeId: 's2', id: 'inv-1', reason: 'r' }))
      .rejects.toMatchObject({ status: 409, message: 'This invoice has already been voided or could not be found.' });
    expect(db.merchantInvoicePayment.findFirst.mock.calls[0][0].where)
      .toEqual({ invoiceId: 'inv-1', reversedAt: null, invoice: { subscription: { storeId: 's2' } } });
    expect(db.platformAdminAudit.create).not.toHaveBeenCalled();
  });

  test("recordInvoicePayment for store 2 cannot pay store 1's invoice", async () => {
    db.merchantInvoice.findFirst.mockResolvedValue(null);
    await expect(changeBilling(ACTOR, {
      action: 'recordInvoicePayment', storeId: 's2', id: 'inv-1', amount: '1.00', reference: 'r', receivedOn: '2026-01-01', reason: 'r',
    })).rejects.toMatchObject({ status: 409 });
    expect(db.merchantInvoice.findFirst.mock.calls[0][0].where).toEqual({ id: 'inv-1', subscription: { storeId: 's2' } });
    expect(db.merchantInvoicePayment.create).not.toHaveBeenCalled();
  });

  test("reverseInvoicePayment for store 2 cannot reverse store 1's payment", async () => {
    db.merchantInvoicePayment.findFirst.mockResolvedValue(null);
    await expect(changeBilling(ACTOR, { action: 'reverseInvoicePayment', storeId: 's2', id: 'pay-1', reason: 'r' })).rejects.toMatchObject({ status: 409 });
    expect(db.merchantInvoicePayment.findFirst.mock.calls[0][0].where).toEqual({ id: 'pay-1', invoice: { subscription: { storeId: 's2' } } });
    expect(db.merchantInvoicePayment.update).not.toHaveBeenCalled();
  });

  test('platform-wide actions (billing policy) still need no store', async () => {
    db.platformBillingPolicy.findFirst.mockResolvedValue(null);
    (db.platformBillingPolicy as Record<string, jest.Mock>).create = jest.fn().mockResolvedValue({ id: 'pol' });
    await expect(changeBilling(ACTOR, { action: 'savePolicy', mode: 'OFF', effectiveDate: '', reason: 'r' })).resolves.toEqual({ id: 'pol' });
  });
});

describe('deciding a held payment', () => {
  const input = { action: 'decideHeldPayment', id: 'o1', decision: 'REFUND', reason: 'The parcel was lost' };

  it('records the decision with its reason', async () => {
    db.heldPayment.updateMany.mockResolvedValue({ count: 1 });
    await expect(changeBilling(ACTOR, input)).resolves.toEqual({ id: 'o1' });
    expect(db.platformAdminAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'Held payment refunded', targetId: 'o1' }) });
  });

  it('refuses a payment that is already decided, and an unknown decision, and records neither', async () => {
    db.heldPayment.updateMany.mockResolvedValue({ count: 0 });
    await expect(changeBilling(ACTOR, input)).rejects.toMatchObject({ status: 409 });
    await expect(changeBilling(ACTOR, { ...input, decision: 'KEEP' })).rejects.toMatchObject({ status: 400 });
    expect(db.platformAdminAudit.create).not.toHaveBeenCalled();
  });
});
