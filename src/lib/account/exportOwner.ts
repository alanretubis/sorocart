import { prisma } from '@/lib/db/prisma';
import { listUploads } from '@/lib/uploads/store';

const ORDERS_PER_READ = 200;

// Everything below names the fields it exports, so a column added later (a secret, say) is never exported by accident.
// The store's Google client secret, sessions and sign-in codes are left out on purpose.
async function accountPart(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      email: true, publicKey: true, googleSub: true, createdAt: true,
      cashOuts: { where: { txHash: { not: null } }, orderBy: { createdAt: 'asc' }, select: { status: true, amount: true, fiatAmount: true, fiatCurrency: true, bankName: true, accountEnd: true, txHash: true, createdAt: true } },
      managedWallet: { select: { publicKey: true, createdAt: true, withdrawals: { orderBy: { createdAt: 'asc' }, select: { assetCode: true, amount: true, destination: true, status: true, txHash: true, createdAt: true } } } },
      subscription: { select: { trialEndsAt: true, paidPlan: true, paidThrough: true, nextPlan: true, suspendedAt: true, suspendedReason: true } },
      accountInvoices: {
        orderBy: { issuedAt: 'asc' },
        select: { planName: true, priceCents: true, memo: true, issuedAt: true, periodStart: true, periodEnd: true, paidAt: true, txHash: true },
      },
    },
  });
  return {
    account: { email: user.email, wallet: user.publicKey, googleConnected: user.googleSub !== null, createdAt: user.createdAt },
    sorocartWallet: user.managedWallet, cashOuts: user.cashOuts, plan: user.subscription, planInvoices: user.accountInvoices,
  };
}

const storePart = (id: string) => prisma.store.findUniqueOrThrow({
  where: { id },
  select: {
    name: true, handle: true, createdAt: true, updatedAt: true, publishedAt: true, paymentAddress: true,
    layout: true, theme: true, pages: true, navigation: true,
    publishedLayout: true, publishedTheme: true, publishedPages: true, publishedNavigation: true,
    handleRedirects: { select: { handle: true, createdAt: true } },
    products: { orderBy: { createdAt: 'asc' }, select: {
      name: true, description: true, priceAmount: true, priceAssetCode: true, compareAtPrice: true, imageUrl: true, inventory: true,
      lowStockThreshold: true, category: true, featured: true, createdAt: true, updatedAt: true,
    } },
    discountCodes: { orderBy: { createdAt: 'asc' }, select: {
      code: true, kind: true, percent: true, amount: true, assetCode: true, minTotal: true, expiresAt: true, maxUses: true, usedCount: true,
      oncePerShopper: true, active: true, createdAt: true,
    } },
    contactSubmissions: { orderBy: { createdAt: 'asc' }, select: { name: true, email: true, message: true, createdAt: true } },
    newsletterSubscriptions: { orderBy: { createdAt: 'asc' }, select: { email: true, createdAt: true } },
    commissionStatements: { orderBy: { issuedAt: 'asc' }, select: {
      assetCode: true, periodStart: true, periodEnd: true, fees: true, credits: true, carried: true, netAmount: true, issuedAt: true,
      lines: { orderBy: { postedAt: 'asc' }, select: { orderNumber: true, amount: true, transactionHash: true, postedAt: true } },
      payments: { orderBy: { recordedAt: 'asc' }, select: { amount: true, reference: true, receivedOn: true, reversedAt: true } },
    } },
    merchantSubscriptions: { orderBy: { createdAt: 'asc' }, select: {
      planName: true, priceCents: true, cadence: true, status: true, startsAt: true, renewsAt: true, endedAt: true,
      invoices: { orderBy: { issuedAt: 'asc' }, select: {
        planName: true, priceCents: true, periodStart: true, periodEnd: true, issuedAt: true, voidedAt: true,
        payments: { orderBy: { recordedAt: 'asc' }, select: { amountCents: true, reference: true, receivedOn: true, reversedAt: true } },
      } },
    } },
  },
});

const ordersAfter = (storeId: string, number: number) => prisma.order.findMany({
  where: { storeId, number: { gt: number } }, orderBy: { number: 'asc' }, take: ORDERS_PER_READ,
  select: {
    number: true, status: true, createdAt: true, statusChangedAt: true, assetCode: true, subtotal: true, discountCode: true, discountAmount: true, total: true,
    name: true, email: true, phone: true, address: true, deliveryLat: true, deliveryLng: true,
    paymentStatus: true, paymentMemo: true, paidAt: true, paidAmount: true, paidTxHash: true, extraTxHashes: true,
    items: { orderBy: { id: 'asc' }, select: { name: true, quantity: true, unitPrice: true, assetCode: true } },
    heldPayment: { select: { status: true, contractId: true, receiver: true, payoutTxHash: true, settledAt: true } },
    refunds: { orderBy: { refundedAt: 'asc' }, select: { originalPaymentTxHash: true, refundTxHash: true, amount: true, assetCode: true, refundedAt: true } },
    issues: { orderBy: { openedAt: 'asc' }, select: {
      reason: true, status: true, outcome: true, openedAt: true, closedAt: true,
      messages: { orderBy: { createdAt: 'asc' }, select: { author: true, event: true, body: true, createdAt: true } },
    } },
  },
});

// The owner's data as one JSON document, in pieces: stores one at a time and orders in batches, so a large account is
// never held in memory or cut off by a response size limit. Decimals are written as strings, dates as ISO 8601.
export async function* exportOwner(userId: string, now: Date): AsyncGenerator<string> {
  const head = JSON.stringify({ exportedAt: now, ...(await accountPart(userId)) });
  yield `${head.slice(0, -1)},"stores":[`;
  const stores = await prisma.store.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  for (const [index, { id }] of stores.entries()) {
    yield `${index ? ',' : ''}${JSON.stringify({ ...(await storePart(id)), uploadedPictures: (await listUploads(id)).map(({ name, url, size }) => ({ name, url, size })) }).slice(0, -1)},"orders":[`;
    let last = 0;
    for (;;) {
      const orders = await ordersAfter(id, last);
      if (orders.length > 0) yield (last ? ',' : '') + orders.map((o) => JSON.stringify(o)).join(',');
      if (orders.length < ORDERS_PER_READ) break;
      last = orders[orders.length - 1].number;
    }
    yield ']}';
  }
  yield ']}';
}
