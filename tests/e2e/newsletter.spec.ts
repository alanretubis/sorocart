import type { Page } from '@playwright/test';
import { expect, generatePublicKey, requireBaseUrl, test, withOwner } from './fixtures';
import { canvasCell, clickEdit, hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import { openStoreSettings } from './helpers/builder';
import { deleteOwner, ownerRowCount, subscriberCount } from './helpers/db';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';
import type { StoreComponent } from '../../src/types/store';
import { storefrontUrl } from './helpers/store';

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
  await openStore(page, await storefrontUrl(owner.api));
  await subscribe(page, 'ada@example.com');
  await expect(page.getByRole('status').filter({ hasText: SUCCESS })).toBeFocused();
  await expect(page.getByLabel('Email address')).toHaveCount(0);
  expect(await subscriberCount(publicKey)).toBe(1);
});

test('subscribing again with the same email in another case stores no second row and shows success', async ({ owner, request, playwright, baseURL }) => {
  const { page, api, publicKey } = owner;
  await publishNewsletterStore(api);
  await openStore(page, await storefrontUrl(owner.api));
  await subscribe(page, 'Ada@Example.com');
  await expect(page.getByRole('status').filter({ hasText: SUCCESS })).toBeVisible();
  expect(await subscriberCount(publicKey)).toBe(1);

  // Again in the browser, upper case with spaces: still a success, still one row.
  await openStore(page, await storefrontUrl(owner.api));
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
  await openStore(page, await storefrontUrl(owner.api));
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
  // Every sign-up request is recorded and answered here, so one would be seen even if it slipped out.
  const sent: string[] = [];
  await page.route('**/api/store/newsletter', (route) => {
    sent.push(route.request().method());
    return route.fulfill({ status: 201, contentType: 'application/json', body: '{"success":true}' });
  });
  await openStore(page, `${await storefrontUrl(owner.api)}/preview`);
  await expect(page.getByText('Sign-ups are turned off in the preview.')).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Subscribe' })).toBeDisabled();
  // Forcing a submit is a no-op too: the form flags the submit as handled, and nothing is sent.
  const handled = await page.getByLabel('Email address').evaluate(
    (el) =>
      new Promise<boolean>((resolve) => {
        const form = (el as HTMLInputElement).form!;
        form.addEventListener('submit', (e) => setTimeout(() => resolve(e.defaultPrevented)), { once: true });
        form.requestSubmit();
      }),
  );
  expect(handled).toBe(true);
  // Let any request the submit might have started reach the route before checking.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(sent).toEqual([]);
  expect(await subscriberCount(publicKey)).toBe(0);
});

test('a sign-up for an unpublished store returns 404 and creates no user or store rows', async ({ owner, request }) => {
  // A key nobody has used: the same 404, and no user or store appears.
  const stranger = generatePublicKey();
  let unknownBody: unknown;
  try {
    const unknown = await request.post('/api/store/newsletter', { data: { publicKey: stranger, email: 'ada@example.com' } });
    expect(unknown.status()).toBe(404);
    unknownBody = await unknown.json();
    expect(await ownerRowCount(stranger)).toBe(0);
  } finally {
    // Nothing should exist, but a regression must not leave rows behind.
    await deleteOwner(stranger);
  }

  // A store with a draft that was never published: the same 404, nothing stored.
  const { api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', HERO_TITLE), newsletter('n', 'Stay in the loop')]) });
  const before = await ownerRowCount(publicKey);
  const draftOnly = await request.post('/api/store/newsletter', { data: { publicKey, email: 'ada@example.com' } });
  expect(draftOnly.status()).toBe(404);
  expect(await draftOnly.json()).toEqual(unknownBody);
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
  await openStoreSettings(page, 'Dashboard');
  const value = page.getByText('Newsletter subscribers', { exact: true }).locator('xpath=following-sibling::p');
  // A store with none shows 0.
  await expect(value).toHaveText('0');

  for (const email of ['ada@example.com', 'grace@example.com']) {
    const res = await request.post('/api/store/newsletter', { data: { publicKey, email } });
    expect(res.status()).toBe(201);
  }
  await page.reload();
  await openStoreSettings(page, 'Dashboard');
  await expect(value).toHaveText('2');
  expect(await subscriberCount(publicKey)).toBe(2);
});

test('an owner adds the block in the builder, edits it, publishes it and a visitor subscribes', async ({ owner }, info) => {
  const { page, publicKey } = owner;
  await openBuilder(page, 0);
  await page.getByRole('button', { name: 'Add Newsletter' }).click();
  const cell = canvasCell(page, 'Stay in the loop');
  // On the canvas the form is shown turned off, without the preview's note.
  await expect(cell.getByLabel('Email address')).toBeDisabled();
  await expect(cell.getByRole('button', { name: 'Subscribe' })).toBeDisabled();
  await expect(page.getByText('Sign-ups are turned off in the preview.')).toHaveCount(0);
  if (!isDesktop(info)) expect(await noHorizontalOverflow(page)).toBe(true);

  const edit = page.getByRole('button', { name: 'Edit newsletter block' });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Heading', { exact: true }).fill('Join our list');
  await page.getByLabel('Button label', { exact: true }).fill('Sign me up');
  await expect
    .poll(async () => {
      const [first] = (await owner.api.readDraft()).components;
      return first?.type === 'NEWSLETTER' ? [first.props.heading, first.props.buttonLabel] : null;
    })
    .toEqual(['Join our list', 'Sign me up']);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(owner.api));
  await expect(page.getByRole('heading', { name: 'Join our list' })).toBeVisible();
  if (!isDesktop(info)) expect(await noHorizontalOverflow(page)).toBe(true);
  await page.getByLabel('Email address').fill('ada@example.com');
  await page.getByRole('button', { name: 'Sign me up' }).click();
  await expect(page.getByRole('status').filter({ hasText: SUCCESS })).toBeFocused();
  expect(await subscriberCount(publicKey)).toBe(1);
});
