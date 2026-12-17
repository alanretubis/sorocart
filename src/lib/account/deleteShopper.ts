import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/auth/http';
import { removeShoppers, scrubOrders } from './scrub';

// Deletes a shopper's account in one store. Refused while an order is pending: the store still needs the address.
// Finished orders stay in the store's records without the shopper's details.
export async function deleteShopperAccount(accountId: string, now: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const account = await tx.shopperAccount.findUnique({ where: { id: accountId }, select: { storeId: true, email: true } });
    if (!account) return;
    // Checkout updates the store's row, so this shopper cannot place an order until this ends.
    await tx.$queryRaw`SELECT "id" FROM "Store" WHERE "id" = ${account.storeId} FOR UPDATE`;
    const pending = await tx.order.count({ where: { accountId, status: 'PENDING' } });
    if (pending > 0) {
      throw new ApiError(409, `You have ${pending} open ${pending === 1 ? 'order' : 'orders'} in this store. You can delete your account once the store has completed or cancelled ${pending === 1 ? 'it' : 'them'}.`);
    }
    if (await tx.heldPayment.count({ where: { status: 'HELD', order: { accountId } } }) > 0) {
      throw new ApiError(409, 'A payment of yours is still held until you accept delivery. Finish that order first, then delete your account.');
    }
    // Nobody is left to answer, so an open order problem ends as withdrawn.
    await tx.orderIssue.updateMany({
      where: { accountId, status: { in: ['OPEN', 'PROPOSED'] } },
      data: { status: 'CLOSED', closeReason: 'WITHDRAWN', closedAt: now, autoCloseAt: null },
    });
    await scrubOrders(tx, { accountId });
    await tx.shopperEmailCode.deleteMany({ where: { storeId: account.storeId, email: account.email } });
    await removeShoppers(tx, { id: accountId });
  }, { maxWait: 10_000, timeout: 15_000 });
}
