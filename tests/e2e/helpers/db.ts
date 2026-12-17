import { randomBytes } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { resolveTestDatabaseUrl } from './test-db-url';

let client: PrismaClient | undefined;

// Created lazily, and only through the guarded URL (throws unless the database is `sorocart_test`).
function db(): PrismaClient {
  if (!client) {
    client = new PrismaClient({ datasources: { db: { url: resolveTestDatabaseUrl() } } });
  }
  return client;
}

export async function disconnectDb(): Promise<void> {
  if (client) {
    const c = client;
    client = undefined;
    await c.$disconnect();
  }
}

// Deletes the accounts `user` matches with everything they own, including their stores. Tolerates none matching.
async function deleteAccounts(user: Prisma.UserWhereInput): Promise<void> {
  const prisma = db();
  // Every store the owner has (an owner can have several).
  const storeIds = (await prisma.store.findMany({ where: { user }, select: { id: true } })).map((s) => s.id);
  const inStores = { in: storeIds };
  await prisma.$transaction([
    // Shopper rows go first: the account's store relation restricts store deletes.
    prisma.oAuthState.deleteMany({ where: { storeId: inStores } }),
    prisma.commissionStatementPayment.deleteMany({ where: { statement: { storeId: inStores } } }),
    prisma.commissionStatementLine.deleteMany({ where: { statement: { storeId: inStores } } }),
    prisma.commissionStatement.deleteMany({ where: { storeId: inStores } }),
    prisma.commissionRefundCredit.deleteMany({ where: { commission: { order: { store: { user } } } } }),
    prisma.merchantCommission.deleteMany({ where: { order: { store: { user } } } }),
    prisma.orderItem.deleteMany({ where: { order: { store: { user } } } }),
    // Only these disposable test-owner records are removed, under the guarded sorocart_test URL.
    prisma.orderRefund.deleteMany({ where: { order: { store: { user } } } }),
    prisma.heldPayment.deleteMany({ where: { order: { store: { user } } } }),
    prisma.order.deleteMany({ where: { store: { user } } }),
    prisma.cartItem.deleteMany({ where: { cart: { store: { user } } } }),
    prisma.cart.deleteMany({ where: { store: { user } } }),
    prisma.shopperSession.deleteMany({ where: { account: { store: { user } } } }),
    prisma.shopperAccount.deleteMany({ where: { store: { user } } }),
    // The owner's sessions also go with the account (cascade); deleted here so none outlives the user row.
    prisma.ownerSession.deleteMany({ where: { user } }),
    prisma.contactSubmission.deleteMany({ where: { store: { user } } }),
    // The subscription's store relation restricts deletes, so these go before the store.
    prisma.newsletterSubscription.deleteMany({ where: { store: { user } } }),
    // Discount codes restrict store deletes too; their orders are already gone.
    prisma.discountCode.deleteMany({ where: { store: { user } } }),
    prisma.product.deleteMany({ where: { store: { user } } }),
    prisma.merchantInvoicePayment.deleteMany({ where: { invoice: { subscription: { store: { user } } } } }),
    prisma.merchantInvoice.deleteMany({ where: { subscription: { store: { user } } } }),
    prisma.merchantSubscription.deleteMany({ where: { store: { user } } }),
    prisma.storeUpload.deleteMany({ where: { storeId: inStores } }),
    prisma.store.deleteMany({ where: { user } }),
    prisma.user.deleteMany({ where: user }),
  ]);
}

/** Deletes every row belonging to the owner with this wallet. Tolerates a missing owner. */
export async function deleteOwner(publicKey: string): Promise<void> {
  await db().walletChallenge.deleteMany({ where: { publicKey } });
  await deleteAccounts({ publicKey });
}

/**
 * Deletes the account with this email, with its stores, sessions and emailed codes, at whatever point a test
 * stopped: with or without a store or a wallet. Tolerates a missing account.
 */
export async function deleteAccountByEmail(email: string): Promise<void> {
  const prisma = db();
  const wallet = (await prisma.user.findUnique({ where: { email }, select: { publicKey: true } }))?.publicKey;
  if (wallet) await prisma.walletChallenge.deleteMany({ where: { publicKey: wallet } });
  await prisma.ownerEmailCode.deleteMany({ where: { email } });
  await deleteAccounts({ email });
}

export interface AccountRecords { userId: string; storeIds: string[]; shopperIds: string[] }

/** The ids behind the account with this wallet, to look at its rows after the account is deleted. */
export async function accountRecords(publicKey: string): Promise<AccountRecords> {
  const user = await db().user.findUniqueOrThrow({
    where: { publicKey }, select: { id: true, stores: { select: { id: true, shopperAccounts: { select: { id: true } } } } },
  });
  return { userId: user.id, storeIds: user.stores.map((s) => s.id), shopperIds: user.stores.flatMap((s) => s.shopperAccounts.map((a) => a.id)) };
}

/** What is left of an account, read straight from the database. */
export async function leftovers({ userId, storeIds, shopperIds }: AccountRecords) {
  const prisma = db();
  const storeId = { in: storeIds };
  const [user, stores, shoppers, orders, issueMessages, products, carts, contacts, subscribers, ownerSessions, shopperSessions] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.store.findMany({ where: { id: storeId } }),
    prisma.shopperAccount.findMany({ where: { id: { in: shopperIds } } }),
    prisma.order.findMany({ where: { storeId }, include: { items: true }, orderBy: { number: 'asc' } }),
    prisma.orderIssueMessage.findMany({ where: { issue: { storeId } } }),
    prisma.product.count({ where: { storeId } }),
    prisma.cart.count({ where: { storeId } }),
    prisma.contactSubmission.count({ where: { storeId } }),
    prisma.newsletterSubscription.count({ where: { storeId } }),
    prisma.ownerSession.count({ where: { userId } }),
    prisma.shopperSession.count({ where: { accountId: { in: shopperIds } } }),
  ]);
  return { user, stores, shoppers, orders, issueMessages, counts: { products, carts, contacts, subscribers, ownerSessions, shopperSessions } };
}

/** Removes the records a deleted account leaves behind. */
export const deleteLeftovers = (userId: string): Promise<void> => deleteAccounts({ id: userId });

/** Number of rows (user, store, products, submissions, subscriptions) that still belong to the owner. */
export async function ownerRowCount(publicKey: string): Promise<number> {
  const prisma = db();
  const [users, stores, products, submissions, subscriptions, shoppers, orders, carts] = await Promise.all([
    prisma.user.count({ where: { publicKey } }),
    prisma.store.count({ where: { user: { publicKey } } }),
    prisma.product.count({ where: { store: { user: { publicKey } } } }),
    prisma.contactSubmission.count({ where: { store: { user: { publicKey } } } }),
    prisma.newsletterSubscription.count({ where: { store: { user: { publicKey } } } }),
    prisma.shopperAccount.count({ where: { store: { user: { publicKey } } } }),
    prisma.order.count({ where: { store: { user: { publicKey } } } }),
    prisma.cart.count({ where: { store: { user: { publicKey } } } }),
  ]);
  return users + stores + products + submissions + subscriptions + shoppers + orders + carts;
}

/** Places an unpaid order straight in the database on one store (`storeId`), as shopper checkout would. Test database only. */
export async function seedOrder(storeId: string, name: string): Promise<number> {
  return db().$transaction(async (tx) => {
    const store = await tx.store.update({ where: { id: storeId }, data: { orderCounter: { increment: 1 } } });
    const email = `${randomBytes(6).toString('hex')}@example.test`;
    const account = await tx.shopperAccount.create({ data: { storeId, email } });
    await tx.order.create({ data: {
      storeId, accountId: account.id, number: store.orderCounter, assetCode: 'XLM', total: '5', name, email,
      phone: '+63 917 123 4567', address: '12 Mango St, Cebu City',
    } });
    return store.orderCounter;
  });
}

/** The store an old handle redirects to, or null when the handle is not a redirect. */
export async function handleRedirectStoreId(handle: string): Promise<string | null> {
  return (await db().storeHandleRedirect.findUnique({ where: { handle }, select: { storeId: true } }))?.storeId ?? null;
}

/** Number of newsletter subscriptions stored for the owner's store. */
export async function subscriberCount(publicKey: string): Promise<number> {
  return db().newsletterSubscription.count({ where: { store: { user: { publicKey } } } });
}

/** Number of users whose key starts with GTEST (leak check). */
export async function leakedTestUsers(): Promise<number> {
  return db().user.count({ where: { publicKey: { startsWith: 'GTEST' } } });
}

/** Number of shopper accounts on the owner's store. */
export async function shopperAccountCount(publicKey: string): Promise<number> {
  return db().shopperAccount.count({ where: { store: { user: { publicKey } } } });
}

/** Stock left on a product, read straight from the database. */
export async function productInventory(productId: string): Promise<number> {
  return (await db().product.findUniqueOrThrow({ where: { id: productId }, select: { inventory: true } })).inventory;
}

/** Uses taken of a discount code on the owner's store, read straight from the database. */
export async function discountUsedCount(publicKey: string, code: string): Promise<number> {
  const row = await db().discountCode.findFirstOrThrow({ where: { code, store: { user: { publicKey } } }, select: { usedCount: true } });
  return row.usedCount;
}

/** Number of orders on the owner's store. */
export async function orderCount(publicKey: string): Promise<number> {
  return db().order.count({ where: { store: { user: { publicKey } } } });
}

/** Removes the payment memo from the owner's orders, as for orders placed before Stellar payments existed. */
export async function clearPaymentMemos(publicKey: string): Promise<void> {
  await db().order.updateMany({ where: { store: { user: { publicKey } } }, data: { paymentMemo: null } });
}

/** Simulate expiry of the sessions of the account with this wallet, only in the guarded browser-test database. */
export async function expireOwnerSessions(publicKey: string): Promise<void> {
  await db().ownerSession.updateMany({ where: { user: { publicKey } }, data: { expiresAt: new Date(0) } });
}

/**
 * Simulate expiry of the sessions of the account with this email. Its earlier codes are forgotten too, so it can be
 * emailed another at once (the app allows one per address a minute). Test database only.
 */
export async function expireSessionsByEmail(email: string): Promise<void> {
  const prisma = db();
  await prisma.ownerEmailCode.deleteMany({ where: { email } });
  await prisma.ownerSession.updateMany({ where: { user: { email } }, data: { expiresAt: new Date(0) } });
}

/** Simulate a code that has run out of time (the API refuses to create one that is already expired). Test database only. */
export async function expireDiscount(publicKey: string, code: string): Promise<void> {
  await db().discountCode.updateMany({ where: { code, store: { user: { publicKey } } }, data: { expiresAt: new Date(0) } });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Marks the order fulfilled `days` days ago (the issue window counts from statusChangedAt). Test database only. */
export async function ageOrderStatusChange(publicKey: string, number: number, days: number): Promise<void> {
  const changed = await db().order.updateMany({
    where: { number, store: { user: { publicKey } } },
    data: { status: 'FULFILLED', statusChangedAt: new Date(Date.now() - days * DAY_MS) },
  });
  if (changed.count !== 1) throw new Error(`ageOrderStatusChange: no order #${number}`);
}

/** Moves the order's proposed issue past its auto-close time, as if 7 days had gone by unanswered. Test database only. */
export async function lapseIssueProposal(publicKey: string, number: number): Promise<void> {
  const changed = await db().orderIssue.updateMany({
    where: { status: 'PROPOSED', order: { number, store: { user: { publicKey } } } },
    data: { autoCloseAt: new Date(Date.now() - 60_000) },
  });
  if (changed.count !== 1) throw new Error(`lapseIssueProposal: no proposed issue on order #${number}`);
}

/** The status of the order's newest issue as stored (not as a read would compute it). Test database only. */
export async function storedIssueStatus(publicKey: string, number: number): Promise<{ status: string; closeReason: string | null } | null> {
  return db().orderIssue.findFirst({
    where: { order: { number, store: { user: { publicKey } } } },
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    select: { status: true, closeReason: true },
  });
}

/** Removes only the billing records tagged by the admin browser test. */
export async function cleanupAdminBilling(actor: string, storeWallet: string, reasonPrefix: string): Promise<void> {
  const prisma = db();
  const where = { actor, reason: { startsWith: reasonPrefix } };
  const audits = await prisma.platformAdminAudit.findMany({ where, select: { action: true, targetId: true } });
  const ids = (action: string) => audits.filter((entry) => entry.action === action).map((entry) => entry.targetId);
  const records = await prisma.merchantSubscription.findMany({
    where: { planId: { in: ids('Plan created') }, store: { user: { publicKey: storeWallet } } },
    select: { id: true },
  });
  const recordIds = records.map((record) => record.id);
  await prisma.$transaction([
    prisma.merchantInvoicePayment.deleteMany({ where: { invoice: { subscriptionId: { in: recordIds } } } }),
    prisma.merchantInvoice.deleteMany({ where: { subscriptionId: { in: recordIds } } }),
    prisma.merchantSubscription.deleteMany({
      where: { id: { in: recordIds } },
    }),
    prisma.merchantBillingPlan.deleteMany({ where: { id: { in: ids('Plan created') } } }),
    prisma.platformBillingPolicy.deleteMany({ where: { id: { in: ids('Billing mode saved') } } }),
    prisma.platformAdminAudit.deleteMany({ where }),
    prisma.platformAdminAudit.deleteMany({
      where: { actor: storeWallet, action: 'Merchant subscription created', targetId: { in: recordIds } },
    }),
  ]);
}

/** A paid order with a commission fee on one of the owner's stores: `storeId`, or the owner's first store. */
export async function seedStatementFee(publicKey: string, paidAt: Date, fee: string, storeId?: string) {
  return db().$transaction(async (tx) => {
    // The named store, else the owner's first store: earliest createdAt, ties by id.
    const first = await tx.store.findFirstOrThrow({
      where: { user: { publicKey }, ...(storeId && { id: storeId }) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true },
    });
    const store = await tx.store.update({ where: { id: first.id }, data: { orderCounter: { increment: 1 } } });
    const email = 'commission-statements@example.test';
    const account = await tx.shopperAccount.upsert({
      where: { storeId_email: { storeId: store.id, email } },
      create: { storeId: store.id, email },
      update: {},
    });
    const hash = randomBytes(32).toString('hex');
    const order = await tx.order.create({ data: {
      storeId: store.id, accountId: account.id, number: store.orderCounter, assetCode: 'XLM', total: '10',
      paymentStatus: 'PAID', paidAmount: '10', paidAt, paidTxHash: hash, name: 'Statement QA', email,
      phone: 'Test', address: 'Test',
    } });
    return tx.merchantCommission.create({ data: {
      orderId: order.id, policyId: 'statement-fixture', rateBps: 250, assetCode: 'XLM',
      paidAt, paidTxHash: hash, payable: '10', originalFee: fee, balance: fee,
    } });
  });
}

export async function seedStatementCredit(commissionId: string, postedAt: Date) {
  const prisma = db();
  const entry = await prisma.merchantCommission.findUniqueOrThrow({
    where: { id: commissionId }, include: { order: { include: { store: { select: { user: true } } } } },
  });
  const hash = randomBytes(32).toString('hex');
  await prisma.$transaction([
    prisma.commissionRefundCredit.create({ data: {
      commission: { connect: { id: entry.id } }, amount: '0.125', recordedAt: postedAt,
      refund: { create: {
        orderId: entry.orderId, originalPaymentTxHash: entry.paidTxHash, originalPaymentOperationId: entry.paidTxHash,
        originalAmount: '10', refundTxHash: hash, refundOperationId: hash, amount: '5',
        assetCode: 'XLM', fromAddress: 'merchant-fixture', toAddress: 'shopper-fixture', memo: 'SC-STATEMENT',
        refundedAt: entry.paidAt, verifiedAt: postedAt, recordedByPublicKey: entry.order.store.user.publicKey ?? 'merchant-fixture',
      } },
    } }),
    prisma.merchantCommission.update({ where: { id: entry.id }, data: { balance: { decrement: '0.125' } } }),
  ]);
}

/** Adds billing policies (test database only) and returns their ids, for removeBillingPolicies. */
export async function addBillingPolicies(policies: Array<{ mode: 'OFF' | 'REQUIRED'; effectiveAt: Date }>): Promise<string[]> {
  const rows = await db().$transaction(policies.map((data) => db().platformBillingPolicy.create({ data, select: { id: true } })));
  return rows.map((row) => row.id);
}

export async function removeBillingPolicies(ids: string[]): Promise<void> {
  await db().platformBillingPolicy.deleteMany({ where: { id: { in: ids } } });
}

/** Sets an account's plan dates (test database only). */
export async function setAccountPlan(publicKey: string, data: { paidPlan?: string | null; paidThrough?: Date | null; trialEndsAt?: Date | null; nextPlan?: string | null; suspendedAt?: Date | null }): Promise<void> {
  const { id: userId } = await db().user.findUniqueOrThrow({ where: { publicKey }, select: { id: true } });
  await db().accountSubscription.upsert({ where: { userId }, update: data, create: { userId, ...data } });
}

/** Makes the account with this email (created when missing, with `publicKey` if given) a platform admin. */
export async function seedPlatformAdmin(email: string, publicKey?: string): Promise<void> {
  const prisma = db();
  const user = await prisma.user.upsert({ where: { email }, update: publicKey ? { publicKey } : {}, create: { email, publicKey } });
  await prisma.platformAdmin.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, note: 'e2e' } });
}

/**
 * Sets how long ago this admin last entered an emailed code, in every browser they confirmed, and lets the app send
 * them another code at once. High-impact changes need a code from the last 15 minutes, and a full run is longer.
 */
export async function setAdminCodeAge(email: string, minutes: number): Promise<void> {
  const prisma = db();
  await prisma.adminBrowser.updateMany({ where: { admin: { user: { email } } }, data: { confirmedAt: new Date(Date.now() - minutes * 60_000) } });
  await prisma.ownerEmailCode.deleteMany({ where: { email } });
}

/** Removes a test admin account made by seedPlatformAdmin, with its sessions and codes. Tolerates a missing one. */
export async function deletePlatformAdminAccount(email: string): Promise<void> {
  const prisma = db();
  const wallets = (await prisma.user.findMany({ where: { email }, select: { publicKey: true } }))
    .flatMap((user) => (user.publicKey ? [user.publicKey] : []));
  // Sessions and the PlatformAdmin row go with the account (onDelete: Cascade).
  await prisma.$transaction([
    prisma.ownerEmailCode.deleteMany({ where: { email } }),
    prisma.walletChallenge.deleteMany({ where: { publicKey: { in: wallets } } }),
    prisma.user.deleteMany({ where: { email, stores: { none: {} } } }),
  ]);
}

/** Storage names of a store's uploads, including ones marked for deletion. */
export async function uploadKeys(storeId: string): Promise<string[]> {
  return (await db().storeUpload.findMany({ where: { key: { startsWith: `stores/${storeId}/` } }, select: { key: true } })).map((u) => u.key);
}

/** Fills the store's storage with a record of this size (no file behind it). */
export async function seedUpload(storeId: string, size: number): Promise<void> {
  await db().storeUpload.create({ data: { storeId, key: `stores/${storeId}/seed-${randomBytes(8).toString('hex')}.png`, name: 'Seed', contentType: 'image/png', size, storedAt: new Date() } });
}

/** Makes the account's sign-ins this many minutes old. Test database only. */
export async function setSessionAge(email: string, minutes: number): Promise<void> {
  await db().ownerSession.updateMany({ where: { user: { email } }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } });
}
