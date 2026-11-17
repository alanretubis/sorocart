import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, requireBaseUrl, test, withOwner } from './fixtures';
import { fakeGoogle } from './helpers/fakeGoogle';
import { shopperAccountCount } from './helpers/db';
import { hero, ordered } from './helpers/blocks';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';
import type { Page } from '@playwright/test';

const identity = (name = 'Sam Shopper') => ({ sub: `sub-${randomUUID()}`, email: `${randomUUID()}@example.com`, name });
const signInButton = (page: Page) => page.getByRole('button', { name: 'Sign in with Google' });
const group = (page: Page) => page.getByRole('group', { name: 'Shopper account' });

async function publishStore(api: StoreApi): Promise<void> {
  await api.saveDraft({ components: ordered([hero('h', 'Welcome to the shop')]) });
  await api.publish();
}

test('a shopper signs in with Google, stays signed in after a reload, and signs out', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  const who = identity('Sam Shopper');
  await fakeGoogle.setIdentity(page.request, who);

  await page.goto(`/store/${publicKey}`);
  await signInButton(page).click();
  await expect(page.getByText('Signed in as Sam Shopper')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}$`));
  expect(await shopperAccountCount(publicKey)).toBe(1);

  await page.reload();
  await expect(page.getByText('Signed in as Sam Shopper')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(signInButton(page)).toBeVisible();
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
});

test('sign-in returns the shopper to the page they were on', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Home')]), pages: [{ id: 'p1', title: 'About us', slug: 'about-us', components: ordered([hero('a', 'About page')]) }] });
  await api.publish();
  await fakeGoogle.setIdentity(page.request, identity());
  await page.goto(`/store/${publicKey}/about-us`);
  await signInButton(page).click();
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}/about-us$`));
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('the same Google user on another store is a separate account and shows signed out there', async ({ owner, playwright, baseURL }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  const who = identity('Pat Both');
  await fakeGoogle.setIdentity(page.request, who);
  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (second) => {
    await publishStore(second.api);
    await page.goto(`/store/${publicKey}`);
    await signInButton(page).click();
    await expect(page.getByText('Signed in as Pat Both')).toBeVisible();

    await page.goto(`/store/${second.publicKey}`);
    await expect(signInButton(page)).toBeVisible();
    await expect(page.getByText('Signed in as Pat Both')).toHaveCount(0);
    await signInButton(page).click();
    await expect(page.getByText('Signed in as Pat Both')).toBeVisible();
    expect(await shopperAccountCount(publicKey)).toBe(1);
    expect(await shopperAccountCount(second.publicKey)).toBe(1);
  });
});

test('denying consent returns to the store with a clear message and creates no account', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setMode(page.request, 'deny');
  await page.goto(`/store/${publicKey}`);
  await signInButton(page).click();
  await expect(group(page).getByRole('alert')).toHaveText("Google sign-in didn't work. Please try again.");
  await expect(page).toHaveURL(new RegExp(`/store/${publicKey}$`));
  await expect(signInButton(page)).toBeVisible();
  expect(await shopperAccountCount(publicKey)).toBe(0);
});

test('a slow Google leaves the shopper signed out with a message', async ({ owner }) => {
  test.setTimeout(60_000);
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setMode(page.request, 'slow-token');
  await page.goto(`/store/${publicKey}`);
  await signInButton(page).click();
  await expect(group(page).getByRole('alert')).toHaveText("Google sign-in didn't work. Please try again.", { timeout: 30_000 });
  expect(await shopperAccountCount(publicKey)).toBe(0);
});

test('an unpublished or unknown store cannot start sign-in', async ({ owner, request }) => {
  const draft = await request.post('/api/shopper/auth/google/start', { data: { store: owner.publicKey } });
  expect(draft.status()).toBe(404);
  const unknown = await request.post('/api/shopper/auth/google/start', { data: { store: 'GTESTNOSUCHSTORE' } });
  expect(unknown.status()).toBe(404);
});

test('a display name with markup shows as text', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity('<img src=x onerror=alert(1)>'));
  await page.goto(`/store/${publicKey}`);
  await signInButton(page).click();
  await expect(group(page)).toContainText('Signed in as <img src=x onerror=alert(1)>');
  await expect(group(page).locator('img')).toHaveCount(0);
});

test('the sign-in control is accessible and fits the screen, signed out and signed in', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity());
  await page.goto(`/store/${publicKey}`);
  await expect(signInButton(page)).toBeVisible();
  const scan = async (label: string) => {
    const results = await new AxeBuilder({ page }).include('[aria-label="Shopper account"]').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), label).toEqual([]);
    expect(await noHorizontalOverflow(page), `${label} overflow`).toBe(true);
  };
  await scan('signed out');
  await signInButton(page).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await scan('signed in');
});

test('the owner preview does not show shopper sign-in', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await page.goto(`/store/${publicKey}/preview`);
  await expect(page.getByText('Welcome to the shop').first()).toBeVisible();
  await expect(signInButton(page)).toHaveCount(0);
});
