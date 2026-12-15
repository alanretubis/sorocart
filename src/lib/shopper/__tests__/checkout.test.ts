/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { CheckoutConflict, checkDiscount, getOrderView, parseContact, placeOrder } from '@/lib/shopper/checkout';
import { DiscountConflict } from '@/lib/discounts/redeem';
import { addToCart, type CartOwner } from '@/lib/shopper/cart';
import { createFakeShopperDb, FakeShopperDb } from './fakeShopperDb';

let db: FakeShopperDb;
jest.mock('@/lib/db/prisma', () => ({ get prisma() { return (globalThis as any).__fakeShopperDb.prisma; } })); // eslint-disable-line @typescript-eslint/no-explicit-any

const contact = { name: 'Ann Shopper', email: 'ann@example.com', phone: '+63 917 123 4567', address: '12 Mango St, Cebu City' };
const acct = (id = 'acc-1'): CartOwner => ({ kind: 'account', accountId: id });
const product = (id: string, over: Record<string, unknown> = {}) => ({ id, storeId: 'st-a', name: `P-${id}`, imageUrl: null, priceAmount: 2.5, priceAssetCode: 'XLM', inventory: 5, ...over });
const stock = (id: string) => db.products.find((p) => p.id === id)!.inventory;

beforeEach(() => {
  db = createFakeShopperDb();
  (globalThis as any).__fakeShopperDb = db; // eslint-disable-line @typescript-eslint/no-explicit-any
  db.products.push(product('p1'), product('p2', { priceAmount: 0.1, inventory: 3 }));
});

describe('parseContact', () => {
  test('accepts valid input, trims it, and keeps only the four contact fields', () => {
    expect(parseContact({ ...contact, name: '  Ann Shopper ', total: '0.01', status: 'FULFILLED' })).toEqual(contact);
  });
  test.each([
    ['name', '', 'Enter your name.'],
    ['name', 'x'.repeat(101), 'Name is too long (100 characters at most).'],
    ['email', 'nope', 'Enter a valid email address.'],
    ['email', `${'a'.repeat(250)}@b.co`, 'Enter a valid email address.'],
    ['phone', '12345', 'Enter a valid phone number.'],
    ['phone', 'call me maybe', 'Enter a valid phone number.'],
    ['phone', '1'.repeat(21), 'Enter a valid phone number.'],
    ['address', 'abc', 'Enter your delivery address.'],
    ['address', 'x'.repeat(501), 'Address is too long (500 characters at most).'],
  ])('rejects a bad %s (%p)', (field, value, message) => {
    expect(() => parseContact({ ...contact, [field]: value })).toThrow(message);
  });
  test('an error never echoes the value', () => {
    try { parseContact({ ...contact, email: 'secret-not-an-email' }); } catch (e) { expect((e as Error).message).not.toContain('secret'); }
  });
  test('non-string fields are rejected', () => {
    expect(() => parseContact({ ...contact, name: 5 })).toThrow();
    expect(() => parseContact(null)).toThrow();
  });
});

describe('placeOrder', () => {
  test('creates a Pending order with server prices, subtracts stock, numbers per store and empties the cart', async () => {
    await addToCart(acct(), 'st-a', 'p1', 2);
    await addToCart(acct(), 'st-a', 'p2', 3);
    const { number } = await placeOrder('acc-1', 'st-a', contact);
    expect(number).toBe(1);
    expect(db.orders).toEqual([expect.objectContaining({ storeId: 'st-a', accountId: 'acc-1', number: 1, status: 'PENDING', assetCode: 'XLM', ...contact })]);
    expect(db.orders[0].total.toString()).toBe('5.3');
    expect(db.orderItems.map((i) => [i.name, i.unitPrice.toString(), i.quantity])).toEqual([['P-p1', '2.5', 2], ['P-p2', '0.1', 3]]);
    expect([stock('p1'), stock('p2')]).toEqual([3, 0]);
    expect(db.carts).toHaveLength(0);
  });
  // Every checkout in a store queues on the store's order counter, and a busy discount code adds a row lock, so the
  // transaction gets more than Prisma's 2 s / 5 s defaults before a shopper sees "We couldn't place your order".
  test('runs in one transaction that may wait 10 s to start and 15 s to finish', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    await placeOrder('acc-1', 'st-a', contact);
    expect(db.transactionOptions).toEqual([{ maxWait: 10_000, timeout: 15_000 }]);
  });
  test('order numbers continue per store', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    await placeOrder('acc-1', 'st-a', contact);
    await addToCart(acct(), 'st-a', 'p1', 1);
    expect((await placeOrder('acc-1', 'st-a', contact)).number).toBe(2);
    expect(db.stores.find((s) => s.id === 'st-b')!.orderCounter).toBe(0);
  });
  test("at the owner's monthly order limit a checkout in any of their stores is a 409 that keeps the cart and stock", async () => {
    db.billing.mode = 'REQUIRED';
    db.billing.freeOrders = 1;
    await addToCart(acct(), 'st-a', 'p1', 1);
    await placeOrder('acc-1', 'st-a', contact);
    db.products.push(product('p3', { storeId: 'st-a2' }));
    await addToCart(acct(), 'st-a2', 'p3', 1);
    await expect(placeOrder('acc-1', 'st-a2', contact)).rejects.toMatchObject({
      status: 409, message: "This store isn't taking new orders right now. Please try again later.",
    });
    expect(db.orders).toHaveLength(1);
    expect(stock('p3')).toBe(5);
    expect(db.carts).toHaveLength(1);
  });
  test('an empty cart is a 400 and creates nothing', async () => {
    await expect(placeOrder('acc-1', 'st-a', contact)).rejects.toMatchObject({ status: 400 });
    expect(db.orders).toHaveLength(0);
  });
  test('a mixed-asset cart is a 409', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    db.products.push(product('usd', { priceAssetCode: 'USDC' }));
    db.cartItems.push({ id: 'x', cartId: db.carts[0].id, productId: 'usd', quantity: 1 });
    await expect(placeOrder('acc-1', 'st-a', contact)).rejects.toMatchObject({ status: 409 });
    expect(db.orders).toHaveLength(0);
    expect(stock('p1')).toBe(5);
  });
  test('stock that fell since adding is a 409 with an issue, and stock is unchanged', async () => {
    await addToCart(acct(), 'st-a', 'p1', 4);
    db.products.find((p) => p.id === 'p1')!.inventory = 2;
    const error = await placeOrder('acc-1', 'st-a', contact).catch((e) => e);
    expect(error).toBeInstanceOf(CheckoutConflict);
    expect(error.status).toBe(409);
    expect(error.issues).toEqual([expect.objectContaining({ productId: 'p1', code: 'insufficient-stock' })]);
    expect(stock('p1')).toBe(2);
    expect(db.orders).toHaveLength(0);
    expect(db.carts).toHaveLength(1);
  });
  test('a deleted product is a 409', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    db.products.splice(db.products.findIndex((p) => p.id === 'p1'), 1);
    await expect(placeOrder('acc-1', 'st-a', contact)).rejects.toMatchObject({ status: 409 });
    expect(db.orders).toHaveLength(0);
  });
  test('when a later line loses a stock race, earlier lines stock changes roll back', async () => {
    await addToCart(acct(), 'st-a', 'p1', 2);
    await addToCart(acct(), 'st-a', 'p2', 2);
    // Simulate a rival taking p2 between pricing and the stock update.
    const real = db.prisma.product.updateMany;
    db.prisma.product.updateMany = async (args: unknown) => {
      const w = (args as { where: { id: string } }).where;
      if (w.id === 'p2') return { count: 0 };
      return real(args as never);
    };
    await expect(placeOrder('acc-1', 'st-a', contact)).rejects.toMatchObject({ status: 409 });
    expect([stock('p1'), stock('p2')]).toEqual([5, 3]);
    expect(db.orders).toHaveLength(0);
    expect(db.stores.find((s) => s.id === 'st-a')!.orderCounter).toBe(0);
  });
});

describe('payment memo', () => {
  const placeWith = async (assetCode: string) => {
    db.products.push(product('x', { priceAssetCode: assetCode }));
    await addToCart(acct(), 'st-a', 'x', 1);
    await placeOrder('acc-1', 'st-a', contact);
    return db.orders[db.orders.length - 1];
  };
  beforeEach(() => { process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'testnet'; process.env.NEXTAUTH_URL = 'http://localhost:3000'; });
  test.each([['XLM'], ['USDC'], ['usdc']])('an order in %s gets a unique text memo', async (code) => {
    expect((await placeWith(code)).paymentMemo).toMatch(/^SC-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
  });
  test('an order in any other asset code gets no memo (the store arranges payment)', async () => {
    expect((await placeWith('EURC')).paymentMemo).toBeUndefined();
  });
  test('no memo is issued when payments are disabled (not on testnet)', async () => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = 'mainnet';
    expect((await placeWith('XLM')).paymentMemo).toBeUndefined();
  });
  test('a memo collision retries the whole order with a new memo', async () => {
    db.products.push(product('x'));
    await addToCart(acct(), 'st-a', 'x', 1);
    const real = db.prisma.order.create;
    let calls = 0;
    db.prisma.order.create = async (args: unknown) => {
      if (++calls === 1) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { target: ['paymentMemo'] } });
      return real(args as never);
    };
    const { number } = await placeOrder('acc-1', 'st-a', contact);
    expect(calls).toBe(2);
    expect(number).toBe(1);
    expect(db.orders).toHaveLength(1);
    expect(stock('x')).toBe(4);
  });
  test('other database errors are not retried', async () => {
    db.products.push(product('x'));
    await addToCart(acct(), 'st-a', 'x', 1);
    db.prisma.order.create = async () => { throw new Error('boom'); };
    await expect(placeOrder('acc-1', 'st-a', contact)).rejects.toThrow('boom');
    expect(stock('x')).toBe(5);
  });
});

describe('delivery pin', () => {
  test('a pin is saved with the order as two decimals and read back as numbers', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    const { number } = await placeOrder('acc-1', 'st-a', contact, { lat: 10.3157, lng: 123.8854 });
    expect(db.orders[0].deliveryLat.toString()).toBe('10.3157');
    expect(db.orders[0].deliveryLng.toString()).toBe('123.8854');
    expect(db.orders[0]).not.toHaveProperty('location');
    expect((await getOrderView('acc-1', 'st-a', number))?.location).toEqual({ lat: 10.3157, lng: 123.8854 });
  });
  test('no pin saves neither field and reads back as null', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    const { number } = await placeOrder('acc-1', 'st-a', contact, null);
    expect(db.orders[0]).not.toHaveProperty('deliveryLat');
    expect(db.orders[0]).not.toHaveProperty('deliveryLng');
    expect((await getOrderView('acc-1', 'st-a', number))?.location).toBeNull();
  });
  test('a half-set row reads as no pin', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    const { number } = await placeOrder('acc-1', 'st-a', contact, null);
    db.orders[0].deliveryLat = 10;
    expect((await getOrderView('acc-1', 'st-a', number))?.location).toBeNull();
  });
});

describe('getOrderView', () => {
  test('returns the order with formatted amounts and plain contact details', async () => {
    await addToCart(acct(), 'st-a', 'p1', 2);
    const { number } = await placeOrder('acc-1', 'st-a', { ...contact, name: '<b>Ann</b>' });
    expect(await getOrderView('acc-1', 'st-a', number)).toMatchObject({
      number: 1, status: 'PENDING', assetCode: 'XLM', total: '5.00', name: '<b>Ann</b>', email: contact.email,
      items: [{ name: 'P-p1', unitPrice: '2.50', quantity: 2, lineTotal: '5.00' }],
    });
  });
  test('is null for another account, another store or an unknown number', async () => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    await placeOrder('acc-1', 'st-a', contact);
    expect(await getOrderView('acc-2', 'st-a', 1)).toBeNull();
    expect(await getOrderView('acc-1', 'st-b', 1)).toBeNull();
    expect(await getOrderView('acc-1', 'st-a', 99)).toBeNull();
  });
});

describe('placeOrder with a discount code', () => {
  const code = (over: Record<string, unknown> = {}) => ({
    id: 'dc-1', storeId: 'st-a', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null,
    expiresAt: null, maxUses: null, usedCount: 0, oncePerShopper: false, active: true, createdAt: new Date(), ...over,
  });
  const used = () => db.discountCodes[0].usedCount;

  test('stores the subtotal, the code and the amount, and the total is the subtotal less the discount', async () => {
    db.discountCodes.push(code());
    db.products.push(product('p3', { priceAmount: 36.5 }));
    await addToCart(acct(), 'st-a', 'p3', 1);
    const { number } = await placeOrder('acc-1', 'st-a', contact, null, 'SUMMER10');
    const order = db.orders[0];
    expect([order.subtotal.toString(), order.discountAmount.toString(), order.total.toString()]).toEqual(['36.5', '3.65', '32.85']);
    expect(order).toMatchObject({ discountCodeId: 'dc-1', discountCode: 'SUMMER10' });
    expect(order.total.equals(order.subtotal.minus(order.discountAmount))).toBe(true);
    expect(used()).toBe(1);
    expect(stock('p3')).toBe(4);
    expect(db.carts).toHaveLength(0);
    expect(await getOrderView('acc-1', 'st-a', number)).toMatchObject({ subtotal: '36.50', total: '32.85', discount: { code: 'SUMMER10', amount: '3.65' } });
  });

  test('the memo is drawn as before', async () => {
    Object.assign(process.env, { NEXT_PUBLIC_STELLAR_NETWORK: 'testnet', NEXTAUTH_URL: 'http://localhost:3000' });
    db.discountCodes.push(code());
    await addToCart(acct(), 'st-a', 'p1', 2);
    await placeOrder('acc-1', 'st-a', contact, null, 'SUMMER10');
    expect(db.orders[0].paymentMemo).toMatch(/^SC-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
    expect(db.orders[0].total.toString()).toBe('4.5');
  });

  test('a refusal rolls everything back: stock, cart, counter and the use', async () => {
    db.discountCodes.push(code({ oncePerShopper: true, usedCount: 1 }));
    db.orders.push({ id: 'old', storeId: 'st-a', accountId: 'acc-1', number: 99, discountCodeId: 'dc-1', status: 'PENDING' });
    await addToCart(acct(), 'st-a', 'p1', 2);
    const error = await placeOrder('acc-1', 'st-a', contact, null, 'SUMMER10').catch((e) => e);
    expect(error).toBeInstanceOf(DiscountConflict);
    expect(error.refusal.code).toBe('already-used');
    expect(stock('p1')).toBe(5);
    expect(db.carts).toHaveLength(1);
    expect(db.orders).toHaveLength(1);
    expect(used()).toBe(1);
    expect(db.stores.find((s) => s.id === 'st-a')!.orderCounter).toBe(0);
  });

  test('the cart is re-priced on the server, so a cart below the minimum is refused', async () => {
    db.discountCodes.push(code({ assetCode: 'XLM', minTotal: new Prisma.Decimal('5') }));
    await addToCart(acct(), 'st-a', 'p1', 2);
    db.products.find((p) => p.id === 'p1')!.priceAmount = 2; // the price fell after the shopper checked the code
    const error = await placeOrder('acc-1', 'st-a', contact, null, 'SUMMER10').catch((e) => e);
    expect(error).toBeInstanceOf(DiscountConflict);
    expect(error.refusal).toEqual({ code: 'below-minimum', message: 'That code needs an order of at least 5.00 XLM.' });
    expect(db.orders).toHaveLength(0);
    expect(used()).toBe(0);
  });

  test('a discount refusal is not retried like a memo collision', async () => {
    db.discountCodes.push(code({ active: false }));
    await addToCart(acct(), 'st-a', 'p1', 1);
    await expect(placeOrder('acc-1', 'st-a', contact, null, 'SUMMER10')).rejects.toBeInstanceOf(DiscountConflict);
    expect(db.calls).toEqual(['discount-lock']);
  });

  test('without a code nothing about the order changes', async () => {
    await addToCart(acct(), 'st-a', 'p1', 2);
    const { number } = await placeOrder('acc-1', 'st-a', contact);
    expect(db.orders[0]).not.toHaveProperty('discountCodeId');
    expect(db.orders[0]).not.toHaveProperty('subtotal');
    expect(db.calls).toEqual([]);
    expect(await getOrderView('acc-1', 'st-a', number)).toMatchObject({ subtotal: '5.00', total: '5.00', discount: null });
  });
});

describe('checkDiscount', () => {
  const code = (over: Record<string, unknown> = {}) => ({
    id: 'dc-1', storeId: 'st-a', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null,
    expiresAt: null, maxUses: 5, usedCount: 2, oncePerShopper: false, active: true, createdAt: new Date(), ...over,
  });

  test('prices the cart as checkout does and returns only the amounts, without taking a use', async () => {
    db.discountCodes.push(code());
    await addToCart(acct(), 'st-a', 'p1', 2);
    expect(await checkDiscount('acc-1', 'st-a', ' summer10 ')).toEqual({ code: 'SUMMER10', subtotal: '5.00', discount: '0.50', total: '4.50', assetCode: 'XLM' });
    expect(db.discountCodes[0].usedCount).toBe(2);
  });
  test.each([[undefined], [null], [''], ['   ']])('no code (%p) is "Enter a discount code."', async (input) => {
    await addToCart(acct(), 'st-a', 'p1', 1);
    await expect(checkDiscount('acc-1', 'st-a', input)).rejects.toMatchObject({ status: 400, message: 'Enter a discount code.' });
  });
  test('an empty cart is a 400', async () => {
    db.discountCodes.push(code());
    await expect(checkDiscount('acc-1', 'st-a', 'SUMMER10')).rejects.toMatchObject({ status: 400, message: 'Your cart is empty.' });
  });
  test("a cart with issues is a 400 with checkout's message", async () => {
    db.discountCodes.push(code());
    await addToCart(acct(), 'st-a', 'p1', 4);
    db.products.find((p) => p.id === 'p1')!.inventory = 1;
    await expect(checkDiscount('acc-1', 'st-a', 'SUMMER10')).rejects.toMatchObject({ status: 400, message: 'Some items in your cart changed. Review your cart and try again.' });
  });
});
