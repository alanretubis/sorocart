// A small in-memory stand-in for the Prisma calls the shopper sign-in code makes.
// Test-only: it lives in __tests__ and is never imported by app code.
import { PLAN_SEED } from '@/lib/plans/catalog';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Owner wallets in Stellar account format: a wallet value resolves to that owner's first store.
export const WALLET_A = `G${'A'.repeat(55)}`;
export const WALLET_B = `G${'B'.repeat(55)}`;
export const WALLET_D = `G${'D'.repeat(55)}`;

export function createFakeShopperDb() {
  // Stores in creation order. WALLET_A owns two (store-a first, store-a-two second); store-a was once old-store-a.
  const stores: Row[] = [
    { id: 'st-a', handle: 'store-a', publicKey: WALLET_A, publishedAt: new Date(), orderCounter: 0 },
    { id: 'st-b', handle: 'store-b', publicKey: WALLET_B, publishedAt: new Date(), orderCounter: 0 },
    { id: 'st-draft', handle: 'store-draft', publicKey: WALLET_D, publishedAt: null, orderCounter: 0 },
    { id: 'st-a2', handle: 'store-a-two', publicKey: WALLET_A, publishedAt: new Date(), orderCounter: 0 },
  ];
  const handleRedirects: Row[] = [{ handle: 'old-store-a', storeId: 'st-a' }];
  const states = new Map<string, Row>();
  const accounts: Row[] = [];
  const sessions = new Map<string, Row>();
  const products: Row[] = [];
  const carts: Row[] = [];
  const cartItems: Row[] = [];
  const orders: Row[] = [];
  const orderItems: Row[] = [];
  const discountCodes: Row[] = [];
  // The order of the discount calls (the lock and the per-shopper count), so tests can check the sequence.
  const calls: string[] = [];
  let n = 0;
  const pick = (row: Row | undefined, select?: Row) => (row && select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : row ?? null);

  const withItems = (cart: Row | undefined, include?: Row) => (cart && include?.items ? { ...cart, items: cartItems.filter((i) => i.cartId === cart.id) } : cart ?? null);
  const matches = (c: Row, where: Row) =>
    (where.accountId === undefined || c.accountId === where.accountId) && (where.guestHash === undefined || c.guestHash === where.guestHash);

  // Every field the store lookups read, whatever they select.
  const storeRow = (s: Row | undefined) => (s ? {
    id: s.id, handle: s.handle, name: null, createdAt: new Date(0), user: { publicKey: s.publicKey }, userId: `owner-${s.publicKey}`,
    publishedAt: s.publishedAt, googleSignIn: s.googleSignIn,
  } : null);

  const transactionOptions: (Row | undefined)[] = [];
  // The billing mode in effect (no policy row by default), and the orders a month the Free plan allows under REQUIRED.
  const billing: { mode: string | null; freeOrders: number } = { mode: null, freeOrders: 30 };
  const prisma = {
    // Rolls the data back if the callback throws, like a real transaction.
    $transaction: async (fn: (tx: unknown) => unknown, options?: Row) => {
      transactionOptions.push(options);
      const snap = { products: products.map((r) => ({ ...r })), carts: carts.map((r) => ({ ...r })), cartItems: cartItems.map((r) => ({ ...r })), orders: orders.map((r) => ({ ...r })), orderItems: orderItems.map((r) => ({ ...r })), stores: stores.map((r) => ({ ...r })), discountCodes: discountCodes.map((r) => ({ ...r })) };
      try { return await fn(prisma); } catch (error) {
        const restore = (target: Row[], rows: Row[]) => { target.length = 0; target.push(...rows); };
        restore(products, snap.products); restore(carts, snap.carts); restore(cartItems, snap.cartItems);
        restore(orders, snap.orders); restore(orderItems, snap.orderItems); restore(stores, snap.stores); restore(discountCodes, snap.discountCodes);
        throw error;
      }
    },
    // Only the discount lock is a raw query. Each condition applies only when the SQL text carries it, so a
    // dropped condition shows up as a wrongly taken use. Parameters are found by the text just before them.
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?').replace(/\s+/g, ' ');
      if (!sql.trim().startsWith('UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1')) throw new Error(`unexpected raw query: ${sql}`);
      calls.push('discount-lock');
      const param = (before: string) => values[strings.findIndex((s) => s.replace(/\s+/g, ' ').trimEnd().endsWith(before))];
      const now = new Date(String(param('"expiresAt" > (')));
      const row = discountCodes.find((d) => d.storeId === param('"storeId" =') && d.code === param('"code" =')
        && (!sql.includes('"active" = true') || d.active)
        && (!sql.includes('"expiresAt" IS NULL OR "expiresAt" >') || d.expiresAt === null || d.expiresAt > now)
        && (!sql.includes('"maxUses" IS NULL OR "usedCount" < "maxUses"') || d.maxUses === null || d.usedCount < d.maxUses));
      if (!row) return [];
      row.usedCount += 1;
      return [{ ...row }];
    },
    platformBillingPolicy: {
      findFirst: async () => (billing.mode ? { mode: billing.mode } : null),
    },
    $executeRaw: async () => 1,
    accountSubscription: { findUnique: async () => null },
    platformBillingSettings: { findUnique: async () => ({ storeLimit: 1, trialDays: 14, graceDays: 7, billingAddress: null }) },
    accountPlan: {
      findMany: async () => PLAN_SEED.map((p) => ({
        key: p.key, name: p.name, priceCents: p.priceCents, storeLimit: p.limits.stores, productLimit: p.limits.products,
        orderLimit: p.key === 'FREE' ? billing.freeOrders : p.limits.ordersPerMonth, storageMb: p.limits.storageMb,
      })),
    },
    discountCode: {
      findUnique: async ({ where }: Row) => discountCodes.find((d) => d.storeId === where.storeId_code.storeId && d.code === where.storeId_code.code) ?? null,
    },
    product: {
      findMany: async ({ where }: Row) => products.filter((p) => p.storeId === where.storeId && (!where.id?.in || where.id.in.includes(p.id))),
      findFirst: async ({ where }: Row) => products.find((p) => p.id === where.id && p.storeId === where.storeId) ?? null,
      updateMany: async ({ where, data }: Row) => {
        const row = products.find((p) => p.id === where.id && p.storeId === where.storeId && (where.inventory?.gte === undefined || p.inventory >= where.inventory.gte));
        if (!row) return { count: 0 };
        row.inventory -= data.inventory.decrement;
        return { count: 1 };
      },
    },
    order: {
      create: async ({ data }: Row) => {
        const { items, ...rest } = data;
        const row = { id: `ord-${++n}`, status: 'PENDING', createdAt: new Date(), ...rest };
        orders.push(row);
        for (const item of items.create) orderItems.push({ id: `oi-${++n}`, orderId: row.id, ...item });
        return row;
      },
      findFirst: async ({ where, include }: Row) => {
        const row = orders.find((o) => o.storeId === where.storeId && o.accountId === where.accountId && o.number === where.number);
        return row ? { ...row, items: include?.items ? orderItems.filter((i) => i.orderId === row.id) : undefined } : null;
      },
      count: async ({ where }: Row) => {
        // The account's orders this month, across its stores.
        if (where.store) {
          const own = stores.filter((s) => `owner-${s.publicKey}` === where.store.userId).map((s) => s.id);
          return orders.filter((o) => own.includes(o.storeId) && o.createdAt >= where.createdAt.gte).length;
        }
        calls.push('order-count');
        return orders.filter((o) => o.discountCodeId === where.discountCodeId && o.accountId === where.accountId
          && (where.status?.not === undefined || o.status !== where.status.not)).length;
      },
    },
    cart: {
      findUnique: async ({ where, include }: Row) => withItems(carts.find((c) => matches(c, where)), include),
      create: async ({ data, include }: Row) => { const row = { id: `cart-${++n}`, updatedAt: new Date(), ...data }; carts.push(row); return withItems(row, include); },
      update: async ({ where, data }: Row) => { const row = carts.find((c) => c.id === where.id)!; Object.assign(row, { updatedAt: new Date() }, data); return row; },
      findMany: async ({ where, take }: Row) => carts.filter((c) => c.updatedAt < where.updatedAt.lt).slice(0, take ?? 1000).map((c) => ({ id: c.id })),
      deleteMany: async ({ where }: Row) => {
        const ids: string[] = where.id?.in ?? [where.id];
        let count = 0;
        for (const id of ids) {
          const at = carts.findIndex((c) => c.id === id);
          if (at === -1) continue;
          carts.splice(at, 1); count++;
          for (let i = cartItems.length - 1; i >= 0; i--) if (cartItems[i].cartId === id) cartItems.splice(i, 1);
        }
        return { count };
      },
      delete: async ({ where }: Row) => { await prisma.cart.deleteMany({ where: { id: where.id } }); return {}; },
    },
    cartItem: {
      findUnique: async ({ where }: Row) => cartItems.find((i) => i.cartId === where.cartId_productId.cartId && i.productId === where.cartId_productId.productId) ?? null,
      create: async ({ data }: Row) => { const row = { id: `ci-${++n}`, ...data }; cartItems.push(row); return row; },
      update: async ({ where, data }: Row) => { const row = cartItems.find((i) => i.id === where.id)!; Object.assign(row, data); return row; },
      delete: async ({ where }: Row) => { const at = cartItems.findIndex((i) => i.id === where.id); if (at !== -1) cartItems.splice(at, 1); return {}; },
    },
    store: {
      findFirst: async ({ where }: Row) => {
        const hit = stores.find((s) => (where.id === undefined || s.id === where.id)
          && (where.user?.publicKey === undefined || s.publicKey === where.user.publicKey)
          && (!where.publishedAt || s.publishedAt !== null));
        return storeRow(hit);
      },
      findUniqueOrThrow: async ({ where }: Row) => storeRow(stores.find((s) => s.id === where.id)!),
      findUnique: async ({ where }: Row) => storeRow(stores.find((s) => (where.id !== undefined ? s.id === where.id : s.handle === where.handle))),
      update: async ({ where, data }: Row) => {
        const hit = stores.find((s) => s.id === where.id)!;
        hit.orderCounter += data.orderCounter.increment;
        return { orderCounter: hit.orderCounter };
      },
    },
    storeHandleRedirect: {
      findUnique: async ({ where }: Row) => {
        const hit = handleRedirects.find((r) => r.handle === where.handle);
        return hit ? { handle: hit.handle, store: storeRow(stores.find((s) => s.id === hit.storeId)) } : null;
      },
    },
    oAuthState: {
      findMany: async () => [],
      create: async ({ data }: Row) => { const row = { id: `os-${++n}`, ...data }; states.set(row.id, row); return row; },
      findUnique: async ({ where }: Row) => Array.from(states.values()).find((s) => s.stateHash === where.stateHash) ?? null,
      deleteMany: async ({ where }: Row) => {
        const ids = where.id?.in ?? [where.id];
        let count = 0;
        for (const id of ids) {
          const row = states.get(id);
          if (!row) continue;
          if (where.browserHash && row.browserHash !== where.browserHash) continue;
          if (where.expiresAt?.gt && row.expiresAt <= where.expiresAt.gt) continue;
          states.delete(id); count++;
        }
        return { count };
      },
    },
    shopperAccount: {
      findUnique: async ({ where }: Row) => {
        const w = where.storeId_googleSub ?? where.storeId_email;
        return accounts.find((a) => a.storeId === w.storeId && (where.storeId_googleSub ? a.googleSub === w.googleSub : a.email === w.email)) ?? null;
      },
      create: async ({ data }: Row) => { const row = { id: `acc-${++n}`, ...data }; accounts.push(row); return row; },
      update: async ({ where, data }: Row) => { const row = accounts.find((a) => a.id === where.id)!; Object.assign(row, data); return row; },
    },
    shopperSession: {
      create: async ({ data }: Row) => { sessions.set(data.tokenHash, data); return data; },
      findFirst: async ({ where, include }: Row) => {
        const row = sessions.get(where.tokenHash);
        if (!row || row.expiresAt <= where.expiresAt.gt) return null;
        const account = accounts.find((a) => a.id === row.accountId)!;
        return { ...row, account: include ? pick(account, include.account.select) : undefined };
      },
      deleteMany: async ({ where }: Row) => ({ count: sessions.delete(where.tokenHash) ? 1 : 0 }),
    },
  };
  return { prisma, billing, stores, states, accounts, sessions, products, carts, cartItems, orders, orderItems, discountCodes, calls, transactionOptions };
}

export type FakeShopperDb = ReturnType<typeof createFakeShopperDb>;
