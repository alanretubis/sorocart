import type { Prisma } from '@prisma/client';

// What is left in place of a shopper on records that stay.
export const DELETED_SHOPPER = 'Deleted shopper';

// Removes the shopper's details from orders that stay as records: contact details, the delivery pin and everything
// written in order problems. Items, amounts, dates and Stellar transactions stay.
export async function scrubOrders(tx: Prisma.TransactionClient, where: Prisma.OrderWhereInput): Promise<void> {
  await tx.orderIssueMessage.updateMany({ where: { issue: { order: where } }, data: { body: '' } });
  await tx.order.updateMany({
    where, data: { name: DELETED_SHOPPER, email: '', phone: '', address: '', deliveryLat: null, deliveryLng: null },
  });
}

// Deletes the shopper accounts in `where` with their sessions and carts. One that has orders stays as a row without an
// identity, because the orders point at it.
export async function removeShoppers(tx: Prisma.TransactionClient, where: Prisma.ShopperAccountWhereInput): Promise<void> {
  // Sessions and carts (with their items) go with the account.
  await tx.shopperAccount.deleteMany({ where: { AND: [where, { orders: { none: {} } }] } });
  const kept = await tx.shopperAccount.findMany({ where, select: { id: true } });
  const ids = { in: kept.map((a) => a.id) };
  await tx.shopperSession.deleteMany({ where: { accountId: ids } });
  await tx.cart.deleteMany({ where: { accountId: ids } });
  // The email is unique in a store, so each row gets its own; `.invalid` can never receive mail.
  for (const { id } of kept) {
    await tx.shopperAccount.update({ where: { id }, data: { email: `${id}@deleted.invalid`, name: null, googleSub: null } });
  }
}
