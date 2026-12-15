# Testing examples

Worked passing and failing examples for SoroCart tests. Rules and commands: [testing.md](../testing.md).

## Accessible checkout

- At 320 CSS px the order total stays visible as the shopper opens and closes **Show order items**.
- Submitting an empty name and an invalid phone shows both messages, focuses the name field, and leaves the order count at zero. A submission that leaves focus on **Place order** fails this check. [Checkout browser tests](../../tests/e2e/shopper-checkout.spec.ts)

## Shopper recovery

- Successful retry. In [the shopper recovery spec](../../tests/e2e/shopper-recovery.spec.ts), the first cart refresh after a checkout conflict returns HTTP 503. Once the cart endpoint responds again, **Try again** clears the warning, preserves the delivery address and enables **Place order**.
- Failure case. While the refresh still returns HTTP 503, the page must flag the visible total as potentially out of date and keep **Place order** disabled. An enabled submit button at this point fails the test.

## Platform admin

- A verified admin enrolls a merchant in a plan, closes the subscription, and switches the platform to commission billing. The log records the actor and reason.
- An account that is not listed as an admin receives HTTP 403 on the admin endpoint even if it owns a store. The admin cannot switch to commission billing while a merchant subscription remains active or paused. [Browser tests](../../tests/e2e/platform-admin.spec.ts)

## Owner accounts

- Passing: a new owner signs up with an emailed code, builds a store without a wallet, and is asked to connect a wallet when they press Publish. After they connect it and sign once, the store publishes and a shopper can open it. [Browser tests](../../tests/e2e/owner-accounts.spec.ts)
- Failing: an owner on an account with no wallet publishes and the store goes live anyway. The first publish must answer 409 `wallet_required`; a published store without a wallet to receive payments fails the test.
- Passing: tab A is open on account A while tab B signs in to account B. Tab A's next save answers 409 `account_changed`, shows "You are now signed in to a different account. Reload this page to continue.", keeps its edits, and account B's draft is unchanged.
- Failing: tab A's save lands in account B's store. Any change to account B's draft from tab A fails the test.
- Passing: linking a wallet that another account owns shows "This wallet is linked to another SoroCart account. Sign in with it instead." and changes neither account.
- Failing: the link moves the wallet from account B to account A, or merges the accounts.
- Passing: a platform admin signs in at `/admin` with an emailed code and sees the dashboard. A wallet session on the same account receives 403 "This account does not have platform admin access."
- Failing: a Google or wallet session on an admin account reads admin data.

## Store-specific Google sign-in

- A verified owner saves a store's Google OAuth client and a new shopper completes sign-in with that client. The settings response contains the client ID and status and leaves out the client secret.
- A signed-out request to change the store's credentials receives HTTP 401. Turning Google off hides its shopper button and causes further Google sign-in requests for that store to receive HTTP 503. [Browser test](../../tests/e2e/store-google-sign-in.spec.ts)

## Shopper email and wallet payments

- A shopper who enters the emailed code at checkout can proceed with the same guest cart. An incorrect code leaves them on the code form without creating an account. [Shopper email browser test](../../tests/e2e/shopper-email.spec.ts)
- A Hana signature for Testnet pays the order. A signature for a different network leaves the order unpaid and creates no Horizon payment. [Wallet payment browser tests](../../tests/e2e/stellar-freighter-pay.spec.ts)

## Example: Product merchandising

Coverage for `feature/product-merchandising` (category, featured, compare-at price, grid collections, sale display). Test files: `src/lib/__tests__/productInput.test.ts`, `productCollections.test.ts`, `src/app/api/store/__tests__/merchandising.test.ts`, `src/hooks/__tests__/useProducts.test.tsx`, the `ProductCard`, `ProductGridBlock`, `ProductGridSettings` and `ProductManager` component tests, and `tests/e2e/merchandising.spec.ts`.

### Passing example
A featured-only grid drops a product after a live product update, with no republish:
```ts
const star = await api.addProduct({ name: 'Star lamp', featured: true });
await api.addProduct({ name: 'Plain chair' });
await api.saveDraft({ components: ordered([grid({ source: 'featured' })]) });
await api.publish();
await page.goto(`/store/${publicKey}`);
await expect.poll(() => gridNames(page)).toEqual(['Star lamp']);

await api.patchProduct(star.id, { featured: false }); // product data is live
await page.reload();
await expect(page.getByText('No products in this collection.')).toBeVisible();
```

### Asserted rejection
A compare-at amount at or below the selling price cannot be saved, including a price-only edit above a stored compare-at amount. The test asserts the rejection and that the stored product is unchanged; it does not break the suite:
```ts
const mug = await api.addProduct({ name: 'Mug', priceAmount: 10, compareAtPrice: 15 });
for (const data of [{ compareAtPrice: 10 }, { compareAtPrice: 4 }, { priceAmount: 15 }, { priceAmount: 20 }]) {
  expect((await api.patchProduct(mug.id, data)).status()).toBe(400);
}
```

### Notes
- Price-pair edits lock the product row (`SELECT … FOR UPDATE`) inside the update transaction so concurrent edits cannot jointly produce an invalid pair. Serializable isolation was tried and rejected: it raised spurious conflicts between unrelated merchants.
- `GET /api/store/products` orders by creation time, so editing a product never moves it in the catalog.
- Price sorting across different asset codes compares the numbers only; there is no currency conversion.
- Browser tests that read client-rendered product lists must poll (`expect.poll`) rather than read once after navigation.

---

## Example: Testing the Drag-and-Drop Canvas
`Canvas` is a controlled component. The page owns the layout state (via a single `useStoreLayout()` call) and passes it down, so tests pass props directly and mock nothing.

### Passing Test
```tsx
// src/components/builder/__tests__/Canvas.test.tsx
import { render, screen } from '@testing-library/react';
import { Canvas } from '@/components/builder/Canvas';
import { THEME_PRESETS } from '@/lib/themePresets';
import { StoreComponent } from '@/types/store';

const components: StoreComponent[] = [
  { id: '1', type: 'HERO', props: { title: 'Test Store' }, position: 0 },
];

const renderCanvas = () =>
  render(
    <Canvas
      publicKey="GABC123"
      components={components}
      onChange={jest.fn()}
      theme={THEME_PRESETS[0].theme}
      pages={[]}
      isLoading={false}
      products={[]}
      productsLoading={false}
    />,
  );

test('renders hero component with title', () => {
  renderCanvas();
  expect(screen.getByText('Test Store')).toBeInTheDocument();
});
```
**Why it passes:** The `HERO` component's title is `Test Store`, and `ComponentRenderer` renders it inside an `h1`.

### Failing Test (shows a bug)
```tsx
test('renders hero component with title', () => {
  renderCanvas();
  expect(screen.getByText('Wrong Title')).toBeInTheDocument();
});
```
**Why it fails:** The canvas renders `Test Store`, not `Wrong Title`. The failing test highlights the mismatch, prompting a fix.

---

## Example: Testing the Theme Editor
`ThemeEditor` takes `theme`, `setTheme` and `saveTheme`. Its labels are not tied to inputs with `htmlFor`, so `getByLabelText` does not work; query the color inputs by selector. The first `input[type="color"]` is Primary Color.

### Passing Test
```tsx
// src/components/builder/__tests__/ThemeEditor.test.tsx
import { render, fireEvent } from '@testing-library/react';
import { ThemeEditor } from '@/components/builder/ThemeEditor';
import { THEME_PRESETS } from '@/lib/themePresets';

const theme = THEME_PRESETS[0].theme;

test('changing a color calls setTheme and saveTheme with the new theme', () => {
  const setTheme = jest.fn();
  const saveTheme = jest.fn();
  const { container } = render(<ThemeEditor theme={theme} setTheme={setTheme} saveTheme={saveTheme} />);
  const input = container.querySelector('input[type="color"]') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(setTheme).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
  expect(saveTheme).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
});
```

### Failing Test (intentionally wrong expectation)
```tsx
test('does not save when a color is changed', () => {
  const saveTheme = jest.fn();
  const { container } = render(<ThemeEditor theme={theme} setTheme={jest.fn()} saveTheme={saveTheme} />);
  const input = container.querySelector('input[type="color"]') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(saveTheme).not.toHaveBeenCalled(); // fails: every color change saves immediately
});
```
**Why it fails:** `updateTheme` always calls `saveTheme`. If the product decision changes (for example, debounced saving), this is the test to update.

---

## Example: Testing API Endpoints (Layout Persistence)
Route handlers take a standard `Request`, so build one with `new Request(url)`. Mock the Prisma client module, which exports `prisma`.

### Passing Test
```ts
/** @jest-environment node */
// src/app/api/store/layout/__tests__/route.test.ts
import { GET } from '@/app/api/store/layout/route';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { upsert: jest.fn() },
    store: { upsert: jest.fn(), findFirst: jest.fn() },
  },
}));

test('GET returns empty layout for unknown user', async () => {
  (prisma.store.findFirst as jest.Mock).mockResolvedValue(null);
  const res = await GET(new Request('http://localhost/api/store/layout?publicKey=GABC'));
  expect(res.status).toBe(200);
  expect((await res.json()).layout).toEqual([]);
});
```

### Failing Test
A failing counterpart mocks `findFirst` to return a store with a layout but still asserts `layout` equals `[]`, so the test fails and surfaces the mismatch. Likewise, calling `GET` without a `publicKey` and expecting status `200` fails because the route returns `400`.
