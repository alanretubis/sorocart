import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { lockKey } from '@/lib/db/lockKey';
import { ApiError } from '@/lib/auth/http';
import { closeLapsedIssues } from '@/lib/issues/store';
import { openWorkMessage, refundDue } from './openOrders';
import { deleteMarkedUploads, markStoreUploads } from '@/lib/uploads/store';
import { removeShoppers, scrubOrders } from './scrub';

export const OPEN_WORK = 'open_work';
const ADMIN_ACCOUNT = 'This account is a platform admin. Remove its admin access first.';
// Every store of the account in one transaction.
const TRANSACTION = { maxWait: 10_000, timeout: 60_000 };

// Deletes the owner's account for good. Refused while a shopper is still owed an order, a refund or an answer.
//
// Orders, refunds, commission statements and paid plan invoices stay, without names, emails, phone numbers or addresses.
// They point at their store and account, so those rows stay too, marked `deletedAt` and stripped: the store keeps only
// its name, the account nothing. An account or store without such records is deleted entirely.
export async function deleteOwnerAccount(userId: string, now: Date): Promise<void> {
  const owned = await prisma.store.findMany({ where: { userId }, select: { id: true } });
  // A proposed answer nobody replied to in time counts as closed.
  for (const { id } of owned) await closeLapsedIssues({ storeId: id }, now);

  const files = await prisma.$transaction(async (tx) => {
    await lockKey(tx, userId);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { publicKey: true, email: true, deletedAt: true, platformAdmin: { select: { userId: true } } } });
    // A second request that waited for the first.
    if (!user || user.deletedAt) return [];
    if (user.platformAdmin) throw new ApiError(409, ADMIN_ACCOUNT);

    // Checkout updates its store's row, so no order can be added to a locked store until this ends.
    await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "userId" = ${userId} ORDER BY "id" FOR UPDATE`;
    const ids = (await tx.store.findMany({ where: { userId }, select: { id: true } })).map((s) => s.id);
    const storeId = { in: ids };
    const [pending, issues, held, paid] = await Promise.all([
      tx.order.count({ where: { storeId, status: 'PENDING' } }),
      tx.orderIssue.count({ where: { storeId, status: { in: ['OPEN', 'PROPOSED'] } } }),
      tx.heldPayment.count({ where: { status: 'HELD', order: { storeId } } }),
      tx.order.findMany({
        // Held money goes back by itself.
        where: { storeId, heldPayment: null, paymentStatus: 'PAID', OR: [{ status: 'CANCELLED' }, { extraTxHashes: { isEmpty: false } }] },
        select: { status: true, paymentStatus: true, paidTxHash: true, paidAmount: true, extraTxHashes: true, refunds: true },
      }),
    ]);
    const message = openWorkMessage({ pending, issues, held, refunds: paid.filter(refundDue).length });
    if (message) throw new ApiError(409, message, OPEN_WORK);

    // Shoppers of these stores.
    await scrubOrders(tx, { storeId });
    await tx.cart.deleteMany({ where: { storeId } });
    await removeShoppers(tx, { storeId });
    await tx.contactSubmission.deleteMany({ where: { storeId } });
    await tx.newsletterSubscription.deleteMany({ where: { storeId } });
    await tx.shopperEmailCode.deleteMany({ where: { storeId } });
    await tx.storeGoogleSignIn.deleteMany({ where: { storeId } });

    // Uploaded pictures: the files go once this has committed, so a rollback never loses one.
    const uploads = await markStoreUploads(tx, ids, now);

    // The stores' content. Old addresses go too, so every link stops working.
    await tx.product.deleteMany({ where: { storeId } });
    await tx.discountCode.deleteMany({ where: { storeId } });
    await tx.storeHandleRedirect.deleteMany({ where: { storeId } });
    await tx.merchantSubscription.updateMany({ where: { storeId, status: { not: 'CANCELED' } }, data: { status: 'CANCELED', endedAt: now } });
    await tx.store.deleteMany({ where: { userId, orders: { none: {} }, commissionStatements: { none: {} }, merchantSubscriptions: { none: {} } } });
    await tx.store.updateMany({ where: { userId }, data: {
      deletedAt: now, handle: null, handleRenamedAt: [], layout: [], theme: {}, pages: [], navigation: Prisma.DbNull,
      publishedAt: null, publishedLayout: Prisma.DbNull, publishedTheme: Prisma.DbNull, publishedPages: Prisma.DbNull, publishedNavigation: Prisma.DbNull,
      paymentAddress: null,
    } });

    // The account: every way to sign in, and anything half-finished.
    await tx.ownerSession.deleteMany({ where: { userId } });
    await tx.ownerEmailCode.deleteMany({ where: { OR: [{ userId }, ...(user.email ? [{ email: user.email }] : [])] } });
    await tx.oAuthState.deleteMany({ where: { OR: [{ userId }, { storeId }] } });
    if (user.publicKey) await tx.walletChallenge.deleteMany({ where: { publicKey: user.publicKey } });
    await tx.managedWallet.deleteMany({ where: { userId } });
    await tx.cashOut.deleteMany({ where: { userId } });
    await tx.cashOutProfile.deleteMany({ where: { userId } });
    await tx.accountSubscription.deleteMany({ where: { userId } });
    await tx.accountInvoice.deleteMany({ where: { userId, paidAt: null } });
    const gone = await tx.user.deleteMany({ where: { id: userId, stores: { none: {} }, accountInvoices: { none: {} } } });
    if (gone.count === 0) await tx.user.update({ where: { id: userId }, data: { publicKey: null, email: null, googleSub: null, deletedAt: now } });
    return uploads;
  }, TRANSACTION);
  // The account is gone either way. Files storage could not delete keep their row, for a later try.
  try { await deleteMarkedUploads(files); } catch { /* tried again later */ }
}
