import { randomBytes } from 'node:crypto';
import { expect, test } from './fixtures';
import { canvasCell, canvasCells, hero, openBuilder, ordered } from './helpers/blocks';
import { createStoreChoice, createStoreInUi, isPhone, openBuilderStoreMenu, openStoreSettings, openStoreSwitcher, switchStore } from './helpers/builder';
import { handleRedirectStoreId, seedOrder } from './helpers/db';
import { openOrderDetails } from './helpers/owner-orders';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';

// These run with MAX_STORES_PER_OWNER=2 (playwright.config.ts); Jest covers the default cap of 1.
const LIMIT_MESSAGE = 'You have reached the store limit for your account.';
const unique = (prefix: string) => `${prefix}-${randomBytes(4).toString('hex')}`;
const storeUrl = (id: string) => new RegExp(`[?&]store=${id}(&|$)`);

/** The owner's first store, saved with one hero block; returns its id and label (its handle: it has no name). */
async function firstStoreWithHero(api: StoreApi, title: string): Promise<{ id: string; label: string }> {
  const id = await api.saveDraft({ components: ordered([hero('h1', title)]) });
  const { stores } = await api.listStores();
  expect(stores.map((s) => s.id)).toEqual([id]);
  return { id, label: stores[0].name || stores[0].handle };
}

/** Polls the store's saved draft until it has `count` blocks, and returns their types in order. */
async function savedBlockTypes(api: StoreApi, count: number): Promise<string[]> {
  await expect.poll(async () => (await api.readDraft()).components.length, { timeout: 10_000 }).toBe(count);
  return (await api.readDraft()).components.map((c) => c.type);
}

test('the owner creates a second store from the switcher, lands in its empty builder, and switches back', async ({ owner }) => {
  const { page, api } = owner;
  const first = await firstStoreWithHero(api, 'First store hero');
  await openBuilder(page, 1);
  await expect(canvasCell(page, 'First store hero')).toBeVisible();

  // Handles are global and the desktop and mobile runs go in parallel, so the name (and its handle) is unique.
  const secondName = `Second shop ${randomBytes(3).toString('hex')}`;
  await createStoreInUi(page, secondName);
  const { stores } = await api.listStores();
  expect(stores.map((s) => s.name)).toEqual(['', secondName]);
  const second = stores[1];
  await expect(page).toHaveURL(storeUrl(second.id));
  await expect(page.getByRole('heading', { name: 'Choose a starting point' })).toBeVisible();
  await expect(canvasCells(page)).toHaveCount(0);
  expect(await noHorizontalOverflow(page)).toBe(true);

  await switchStore(page, first.label);
  await expect(page).toHaveURL(storeUrl(first.id));
  await expect(canvasCell(page, 'First store hero')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose a starting point' })).toHaveCount(0);
  // The new store is still empty: nothing from the first store leaked into it.
  expect((await api.forStore(second.id).readDraft()).components).toEqual([]);
});

test('two tabs on two stores each save a block to their own store', async ({ owner, context }) => {
  const { page, api } = owner;
  const first = await firstStoreWithHero(api, 'Store one hero');
  const second = await api.createStore('Store two');
  await api.forStore(second.id).saveDraft({ components: ordered([hero('h2', 'Store two hero')]) });

  const other = await context.newPage();
  await page.goto(`/?store=${first.id}`);
  await other.goto(`/?store=${second.id}`);
  for (const [tab, title] of [[page, 'Store one hero'], [other, 'Store two hero']] as const) {
    await expect(canvasCell(tab, title)).toBeVisible();
    const blocks = tab.getByRole('button', { name: 'Blocks', exact: true });
    if (await blocks.isVisible()) await blocks.click();
  }
  await page.getByRole('button', { name: 'Add Text Block' }).click();
  await other.getByRole('button', { name: 'Add Footer' }).click();

  expect(await savedBlockTypes(api.forStore(first.id), 2)).toEqual(['HERO', 'TEXT_BLOCK']);
  expect(await savedBlockTypes(api.forStore(second.id), 2)).toEqual(['HERO', 'FOOTER']);
  // Each tab still shows only its own store.
  await expect(canvasCell(page, 'Store two hero')).toHaveCount(0);
  await expect(canvasCell(other, 'Store one hero')).toHaveCount(0);
});

test('the Orders page opened from store 2 lists only store 2\'s orders, and links keep the store', async ({ owner }) => {
  const { page, api } = owner;
  const first = await firstStoreWithHero(api, 'Store one hero');
  const second = await api.createStore('Store two');
  await api.forStore(second.id).saveDraft({ components: ordered([hero('h2', 'Store two hero')]) });
  await seedOrder(first.id, 'Store One Buyer');
  await seedOrder(second.id, 'Store Two Buyer');

  await page.goto(`/?store=${second.id}`);
  await expect(canvasCell(page, 'Store two hero')).toBeVisible();
  await openBuilderStoreMenu(page);
  await page.getByRole('link', { name: /^Orders/ }).click();
  await expect(page).toHaveURL(new RegExp(`/orders\\?store=${second.id}$`));
  await expect(page.getByRole('article')).toHaveCount(1);
  await openOrderDetails(page, 1);
  await expect(page.getByRole('article', { name: 'Order #1' })).toContainText('Store Two Buyer');
  await expect(page.getByText('Store One Buyer')).toHaveCount(0);

  await page.getByRole('link', { name: 'Back to builder' }).click();
  await expect(page).toHaveURL(storeUrl(second.id));
  await expect(canvasCell(page, 'Store two hero')).toBeVisible();
});

test('at the store limit, Create store is disabled with the reason', async ({ owner }) => {
  const { page, api } = owner;
  await firstStoreWithHero(api, 'Store one hero');
  await api.createStore('Store two');
  await openBuilder(page, 1);
  await openStoreSwitcher(page);
  const create = createStoreChoice(page);
  if (isPhone(page)) await expect(create).toHaveAttribute('aria-disabled', 'true');
  else await expect(create).toBeDisabled();
  // The desktop and phone switchers both carry the message; only the open one shows.
  await expect(page.getByText(LIMIT_MESSAGE).filter({ visible: true })).toBeVisible();
});

test('renaming the store address in Identity checks availability and keeps the old address working', async ({ owner }) => {
  const { page, api } = owner;
  const first = await firstStoreWithHero(api, 'Store one hero');
  const oldHandle = (await api.listStores()).stores[0].handle;
  const taken = unique('taken');
  await api.createStore('Store two', taken);
  const next = unique('renamed');

  await openBuilder(page, 1);
  const dialog = await openStoreSettings(page, 'Identity');
  const field = dialog.getByLabel('Store address');
  await expect(field).toHaveValue(oldHandle);
  await field.fill(taken);
  await expect(dialog.getByText('That handle is taken.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save address' })).toBeDisabled();
  await field.fill(next);
  await expect(dialog.getByText(`/s/${next} is available.`)).toBeVisible();
  await dialog.getByRole('button', { name: 'Save address' }).click();
  await expect(dialog.getByText('Address saved. Links to your old address keep working.')).toBeVisible();

  const { stores } = await api.listStores();
  expect(stores[0]).toMatchObject({ id: first.id, handle: next });
  expect(await handleRedirectStoreId(oldHandle)).toBe(first.id);
});

test('a brand-new wallet sees the empty builder, and its first save creates the store and puts it in the URL', async ({ owner }) => {
  const { page, api } = owner;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Choose a starting point' })).toBeVisible();
  // No error: neither the load failure nor the unknown-store message.
  await expect(page.getByText(/couldn't load your store|couldn't find that store/i)).toHaveCount(0);
  expect((await api.listStores()).stores).toEqual([]);
  const blocks = page.getByRole('button', { name: 'Blocks', exact: true });
  if (await blocks.isVisible()) await blocks.click();
  await page.getByRole('button', { name: 'Add Text Block' }).click();

  await expect.poll(async () => (await api.listStores()).stores.length, { timeout: 10_000 }).toBe(1);
  const [store] = (await api.listStores()).stores;
  await expect(page).toHaveURL(storeUrl(store.id));
  expect(await savedBlockTypes(api, 1)).toEqual(['TEXT_BLOCK']);
});

test('an unknown store in the URL says so and offers the way back to the first store', async ({ owner }) => {
  const { page, api } = owner;
  await firstStoreWithHero(api, 'Store one hero');
  await page.goto('/?store=not-a-store-of-yours');
  await expect(page.getByText("We couldn't find that store.")).toBeVisible();
  await expect(canvasCells(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Open your first store' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(canvasCell(page, 'Store one hero')).toBeVisible();
});

test('a brand-new wallet saving a draft and adding a product at once ends with exactly one store', async ({ owner }) => {
  const { api } = owner;
  await Promise.all([api.saveDraft({ components: ordered([hero('h1', 'Raced hero')]) }), api.addProduct({ name: 'Raced product' })]);
  const { stores } = await api.listStores();
  expect(stores).toHaveLength(1);
});

test.describe('with auto-save off', () => {
  test.use({ autoSave: false });

  test('switching with unsaved edits asks first; Discard opens the other store and leaves both stores as saved', async ({ owner }) => {
    const { page, api } = owner;
    const first = await firstStoreWithHero(api, 'Store one hero');
    const second = await api.createStore('Store two');
    await api.forStore(second.id).saveDraft({ components: ordered([hero('h2', 'Store two hero')]) });

    await openBuilder(page, 1);
    await page.getByRole('button', { name: 'Add Text Block' }).click();
    await expect(canvasCells(page)).toHaveCount(2);

    await switchStore(page, 'Store two');
    const dialog = page.getByRole('alertdialog', { name: 'Unsaved changes' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save and switch' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Discard changes' }).click();
    await expect(dialog).toBeHidden();

    await expect(page).toHaveURL(storeUrl(second.id));
    await expect(canvasCell(page, 'Store two hero')).toBeVisible();
    await expect(canvasCells(page)).toHaveCount(1);
    expect((await api.forStore(first.id).readDraft()).components.map((c) => c.type)).toEqual(['HERO']);
    expect((await api.forStore(second.id).readDraft()).components.map((c) => c.type)).toEqual(['HERO']);

    // Nothing unsaved now: switching back asks nothing and shows the first store as saved.
    await switchStore(page, first.label);
    await expect(page).toHaveURL(storeUrl(first.id));
    await expect(canvasCell(page, 'Store one hero')).toBeVisible();
    await expect(canvasCells(page)).toHaveCount(1);
    await expect(dialog).toHaveCount(0);
  });

  test('Save and switch saves the edit to the first store only, then opens the other store', async ({ owner }) => {
    const { page, api } = owner;
    const first = await firstStoreWithHero(api, 'Store one hero');
    const second = await api.createStore('Store two');
    await api.forStore(second.id).saveDraft({ components: ordered([hero('h2', 'Store two hero')]) });

    await openBuilder(page, 1);
    await page.getByRole('button', { name: 'Add Text Block' }).click();
    await expect(canvasCells(page)).toHaveCount(2);

    await switchStore(page, 'Store two');
    const dialog = page.getByRole('alertdialog', { name: 'Unsaved changes' });
    await dialog.getByRole('button', { name: 'Save and switch' }).click();
    await expect(dialog).toBeHidden();

    await expect(page).toHaveURL(storeUrl(second.id));
    await expect(canvasCell(page, 'Store two hero')).toBeVisible();
    await expect(canvasCells(page)).toHaveCount(1);
    expect((await api.forStore(first.id).readDraft()).components.map((c) => c.type)).toEqual(['HERO', 'TEXT_BLOCK']);
    expect((await api.forStore(second.id).readDraft()).components.map((c) => c.type)).toEqual(['HERO']);
  });
});
