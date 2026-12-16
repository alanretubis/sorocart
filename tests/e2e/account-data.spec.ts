import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, requireBaseUrl, test } from './fixtures';
import { authenticate } from './helpers/auth';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { accountRecords, deleteLeftovers, leftovers } from './helpers/db';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { DEFAULT_CONTACT, placeShopperOrderKeepingSession, publishShop } from './helpers/shopper';
import { storefrontUrl, storeHandle } from './helpers/store';
import { shortAddress } from '../../src/lib/shortAddress';

// Downloading and deleting an account's data, checked in the database, and the pages that describe it.

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 50 };

async function openAccountSettings(page: Page, publicKey: string) {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: shortAddress(publicKey) }).click();
  await page.getByRole('menuitem', { name: 'Account settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Account settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectAccessible(page: Page, include: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).include(include).withTags(WCAG_TAGS).analyze();
  expect(formatViolations(violations)).toEqual([]);
}

test('an owner downloads their data, finishes the open order and deletes the account; records stay without personal details', async ({ owner, browser, baseURL, playwright }, testInfo) => {
  test.setTimeout(120_000);
  const { page, api, publicKey, keypair } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const url = await storefrontUrl(api);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 2);
  const records = await accountRecords(publicKey);
  try {
    const dialog = await openAccountSettings(page, publicKey);
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download my data' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^sorocart-data-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(data.account.wallet).toBe(publicKey);
    expect(data.stores).toHaveLength(1);
    expect(data.stores[0].products).toEqual([expect.objectContaining({ name: 'Mug' })]);
    expect(data.stores[0].orders).toEqual([expect.objectContaining({ number: placed.number, email: DEFAULT_CONTACT.email, items: [expect.objectContaining({ name: 'Mug', quantity: 2 })] })]);

    // Refused while the order is pending, and nothing is lost.
    await dialog.getByRole('button', { name: 'Delete account' }).click();
    await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
    await expectAccessible(page, '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Delete my account' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Your stores have 1 pending order. Finish these first, then delete your account.');
    expect((await leftovers(records)).counts.products).toBe(1);

    expect((await api.request.patch(`/api/store/orders/${placed.number}`, { data: { action: 'fulfill' } })).status()).toBe(200);
    await dialog.getByRole('button', { name: 'Delete my account' }).click();
    await expect(page.getByRole('heading', { name: 'Ready to open your store?' })).toBeVisible();
    expect((await (await page.request.get('/api/auth/session')).json()).account).toBeNull();
    // The store's link is dead and its content is no longer served (the data API answers an unknown store with nothing).
    expect((await page.request.get(url)).status()).toBe(404);
    expect(await (await page.request.get(`/api/store/published?store=${url.split('/').pop()}`)).json()).toMatchObject({ layout: [], theme: {}, publishedAt: null });

    const left = await leftovers(records);
    expect(left.counts).toEqual({ products: 0, carts: 0, contacts: 0, subscribers: 0, ownerSessions: 0, shopperSessions: 0 });
    expect(left.user).toMatchObject({ publicKey: null, email: null, googleSub: null, deletedAt: expect.any(Date) });
    expect(left.stores).toEqual([expect.objectContaining({ handle: null, publishedAt: null, publishedLayout: null, paymentAddress: null, layout: [], deletedAt: expect.any(Date) })]);
    expect(left.shoppers).toEqual([expect.objectContaining({ name: null, googleSub: null, email: `${records.shopperIds[0]}@deleted.invalid` })]);
    expect(left.orders).toEqual([expect.objectContaining({ number: placed.number, status: 'FULFILLED', name: 'Deleted shopper', email: '', phone: '', address: '' })]);
    expect(left.orders[0].items).toEqual([expect.objectContaining({ name: 'Mug', quantity: 2 })]);

    // The same wallet starts again with an empty account.
    const again = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: new URL(requireBaseUrl(baseURL)).origin } });
    try {
      await authenticate(again, keypair, baseURL!);
      const { account } = await (await again.get('/api/auth/session')).json();
      expect(account.wallet).toBe(publicKey);
      expect(account.id).not.toBe(records.userId);
      expect((await (await again.get('/api/stores')).json()).stores).toEqual([]);
    } finally { await again.dispose(); }
  } finally {
    await placed.close();
    await deleteLeftovers(records.userId);
  }
});

test('an owner without orders leaves no rows behind', async ({ owner }) => {
  const { api, publicKey } = owner;
  await publishShop(api, [MUG]);
  const records = await accountRecords(publicKey);
  expect((await api.request.delete('/api/account', { data: { confirm: 'DELETE' } })).status()).toBe(200);
  const left = await leftovers(records);
  expect([left.user, left.stores]).toEqual([null, []]);
});

test('a shopper deletes their account once their order is finished, and the store keeps the order without their details', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const { page } = placed;
    await page.goto(`${await storefrontUrl(api)}/orders`);
    const section = page.getByRole('region', { name: 'Your account in this store' });
    await section.getByRole('button', { name: 'Delete account' }).click();
    await section.getByLabel('Type DELETE to confirm').fill('DELETE');
    await expectAccessible(page, 'section');
    expect(await noHorizontalOverflow(page)).toBe(true);
    await section.getByRole('button', { name: 'Delete my account' }).click();
    await expect(section.getByRole('alert')).toContainText('You have 1 open order in this store.');

    expect((await api.request.patch(`/api/store/orders/${placed.number}`, { data: { action: 'fulfill' } })).status()).toBe(200);
    // A problem on the finished order, with details in its message, does not stop the shopper: it ends as withdrawn.
    const issue = await page.request.post(`/api/shopper/orders/${placed.number}/issue`, {
      headers: { Origin: new URL(baseURL!).origin }, data: { store: await storeHandle(api), reason: 'NOT_ARRIVED', body: 'Please call Order Shopper at 12 Mango St' },
    });
    expect(issue.status(), await issue.text()).toBeLessThan(300);
    const records = await accountRecords(publicKey);
    expect((await leftovers(records)).issueMessages.map((m) => m.body)).toContain('Please call Order Shopper at 12 Mango St');
    // The owner cannot leave while it is open.
    const refused = await api.request.delete('/api/account', { data: { confirm: 'DELETE' } });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error).toContain('1 open order problem.');
    await section.getByRole('button', { name: 'Delete my account' }).click();
    await expect(page.getByText('Sign in to see your orders.')).toBeVisible();

    const left = await leftovers(records);
    expect(left.counts).toMatchObject({ products: 1, shopperSessions: 0 });
    expect(left.user?.deletedAt).toBeNull();
    expect(left.issueMessages.length).toBeGreaterThan(0);
    expect(left.issueMessages.every((m) => m.body === '')).toBe(true);
    // With the problem withdrawn and the order finished, nothing is open any more.
    expect((await (await api.request.get('/api/store/orders')).json()).issueCount).toBe(0);
    expect(left.shoppers).toEqual([expect.objectContaining({ name: null, googleSub: null })]);
    const { orders } = await (await api.request.get('/api/store/orders')).json();
    expect(orders).toEqual([expect.objectContaining({ number: placed.number, name: 'Deleted shopper', email: '', phone: '', address: '' })]);
  } finally { await placed.close(); }
});

test('the privacy and terms pages are linked from the landing page, readable and accessible', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Signing in with Google' })).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) { await setColorScheme(page, scheme); await expectAccessible(page, 'body'); }
  expect(await noHorizontalOverflow(page)).toBe(true);

  await page.getByRole('link', { name: 'Terms' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms' })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Free \$0 1 10 30 100 MB$/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Standard \$9 3 100 300 1 GB$/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Premium \$29 10 1,000 3,000 2 GB$/ })).toBeVisible();
  await expectAccessible(page, 'body');
  expect(await noHorizontalOverflow(page)).toBe(true);
});

// Google Search Console reads this file to confirm who owns the site. Removing it ends the verification.
test('the Google site verification file is served unchanged', async ({ request }) => {
  const response = await request.get('/google5199222a76ca52a3.html', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect((await response.text()).trim()).toBe('google-site-verification: google5199222a76ca52a3.html');
});
