import type { Page } from '@playwright/test';
import { expect, generatePublicKey, requireBaseUrl, test, withOwner } from './fixtures';
import { hero, ordered } from './helpers/blocks';
import { ownerRowCount, subscriberCount } from './helpers/db';
import type { StoreApi } from './helpers/store';
import type { StoreComponent } from '../../src/types/store';

const HERO_TITLE = 'Newsletter store';
const SUCCESS = 'Thanks for subscribing!';

const newsletter = (id: string, heading: string): StoreComponent => ({
  id,
  position: 0,
  type: 'NEWSLETTER',
  props: { heading, intro: 'News about new products.', buttonLabel: 'Subscribe', successMessage: SUCCESS },
});

/** Saves a store with a hero and a newsletter block, and publishes it. */
async function publishNewsletterStore(api: StoreApi): Promise<void> {
  await api.saveDraft({ components: ordered([hero('h', HERO_TITLE), newsletter('n', 'Stay in the loop')]) });
  await api.publish();
}

async function openStore(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole('heading', { name: HERO_TITLE })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stay in the loop' })).toBeVisible();
}

async function subscribe(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Subscribe' }).click();
}

test('a visitor subscribes to a published store and sees the success message; one row is stored', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishNewsletterStore(api);
  await openStore(page, `/store/${publicKey}`);
  await subscribe(page, 'ada@example.com');
  await expect(page.getByRole('status').filter({ hasText: SUCCESS })).toBeFocused();
  await expect(page.getByLabel('Email address')).toHaveCount(0);
  expect(await subscriberCount(publicKey)).toBe(1);
});

test('subscribing again with the same email in another case stores no second row and shows success', async ({ owner, request, playwright, baseURL }) => {
  const { page, api, publicKey } = owner;
  await publishNewsletterStore(api);
  await openStore(page, `/store/${publicKey}`);
  await subscribe(page, 'Ada@Example.com');
  await expect(page.getByRole('status').filter({ hasText: SUCCESS })).toBeVisible();
  expect(await subscriberCount(publicKey)).toBe(1);

  // Again in the browser, upper case with spaces: still a success, still one row.
  await openStore(page, `/store/${publicKey}`);
  await subscribe(page, '  ADA@EXAMPLE.COM  ');
  await expect(page.getByRole('status').filter({ hasText: SUCCESS })).toBeVisible();
  expect(await subscriberCount(publicKey)).toBe(1);

  // And through the API: the answer is the same as for a new sign-up.
  const res = await request.post('/api/store/newsletter', { data: { publicKey, email: ' aDa@example.COM ' } });
  expect(res.status()).toBe(201);
  expect(await res.json()).toEqual({ success: true });
  expect(await subscriberCount(publicKey)).toBe(1);

  // The same email on another store is that store's own row.
  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (other) => {
    await publishNewsletterStore(other.api);
    const second = await request.post('/api/store/newsletter', { data: { publicKey: other.publicKey, email: 'ada@example.com' } });
    expect(second.status()).toBe(201);
    expect(await subscriberCount(other.publicKey)).toBe(1);
    expect(await subscriberCount(publicKey)).toBe(1);
  });
});

test('an invalid email shows the error and stores nothing', async ({ owner, request }) => {
  const { page, api, publicKey } = owner;
  await publishNewsletterStore(api);
  await openStore(page, `/store/${publicKey}`);
  await subscribe(page, 'not-an-email');
  await expect(page.getByRole('alert').filter({ hasText: 'Enter a valid email address.' })).toBeVisible();
  await expect(page.getByLabel('Email address')).toHaveAttribute('aria-invalid', 'true');
  // The server refuses it too, when the form's own check is skipped.
  const res = await request.post('/api/store/newsletter', { data: { publicKey, email: 'not-an-email' } });
  expect(res.status()).toBe(400);
  expect(await subscriberCount(publicKey)).toBe(0);
});

test('the preview shows the form disabled and stores nothing', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishNewsletterStore(api);
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/store/newsletter')) sent.push(r.url());
  });
  await openStore(page, `/store/${publicKey}/preview`);
  await expect(page.getByText('Sign-ups are turned off in the preview.')).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Subscribe' })).toBeDisabled();
  // Submitting by keyboard is a no-op too.
  await page.getByLabel('Email address').evaluate((el) => (el as HTMLInputElement).form?.requestSubmit());
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(sent).toEqual([]);
  expect(await subscriberCount(publicKey)).toBe(0);
});

test('a sign-up for an unpublished store returns 404 and creates no user or store rows', async ({ owner, request }) => {
  // A key nobody has used: the same 404, and no user or store appears.
  const stranger = generatePublicKey();
  const unknown = await request.post('/api/store/newsletter', { data: { publicKey: stranger, email: 'ada@example.com' } });
  expect(unknown.status()).toBe(404);
  expect(await ownerRowCount(stranger)).toBe(0);

  // A store with a draft that was never published: the same 404, nothing stored.
  const { api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', HERO_TITLE), newsletter('n', 'Stay in the loop')]) });
  const before = await ownerRowCount(publicKey);
  const draftOnly = await request.post('/api/store/newsletter', { data: { publicKey, email: 'ada@example.com' } });
  expect(draftOnly.status()).toBe(404);
  expect(await draftOnly.json()).toEqual(await unknown.json());
  expect(await subscriberCount(publicKey)).toBe(0);
  expect(await ownerRowCount(publicKey)).toBe(before);
});

test('an oversized body gets 413', async ({ owner, request }) => {
  const { api, publicKey } = owner;
  await publishNewsletterStore(api);
  const res = await request.post('/api/store/newsletter', {
    headers: { 'Content-Type': 'application/json' },
    data: JSON.stringify({ publicKey, email: 'ada@example.com', padding: 'x'.repeat(4096) }),
  });
  expect(res.status()).toBe(413);
  expect(await subscriberCount(publicKey)).toBe(0);
});

test('the builder Dashboard shows the subscriber count after a reload', async ({ owner, request }) => {
  const { page, api, publicKey } = owner;
  await publishNewsletterStore(api);
  await page.goto('/');
  const value = page.getByText('Newsletter subscribers', { exact: true }).locator('xpath=following-sibling::p');
  // A store with none shows 0.
  await expect(value).toHaveText('0');

  for (const email of ['ada@example.com', 'grace@example.com']) {
    const res = await request.post('/api/store/newsletter', { data: { publicKey, email } });
    expect(res.status()).toBe(201);
  }
  await page.reload();
  await expect(value).toHaveText('2');
  expect(await subscriberCount(publicKey)).toBe(2);
});
