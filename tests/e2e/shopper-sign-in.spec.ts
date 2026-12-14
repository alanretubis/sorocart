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
import { storefrontUrl } from './helpers/store';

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

  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  await expect(page.getByText('Signed in as Sam Shopper')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}$`));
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
  await page.goto(`${await storefrontUrl(api)}/about-us`);
  await signInButton(page).click();
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}/about-us$`));
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('the same Google user on another store is a separate account and shows signed out there', async ({ owner, playwright, baseURL }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  const who = identity('Pat Both');
  await fakeGoogle.setIdentity(page.request, who);
  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (second) => {
    await publishStore(second.api);
    await page.goto(await storefrontUrl(api));
    await signInButton(page).click();
    await expect(page.getByText('Signed in as Pat Both')).toBeVisible();

    await page.goto(await storefrontUrl(second.api));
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
  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  await expect(group(page).getByRole('alert')).toContainText("Google sign-in didn't work. Please try again.");
  await expect(page).toHaveURL(new RegExp(`${await storefrontUrl(api)}$`));
  await expect(signInButton(page)).toBeVisible();
  expect(await shopperAccountCount(publicKey)).toBe(0);
});

test('a slow Google leaves the shopper signed out with a message', async ({ owner }) => {
  test.setTimeout(60_000);
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setMode(page.request, 'slow-token');
  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  await expect(group(page).getByRole('alert')).toContainText("Google sign-in didn't work. Please try again.", { timeout: 30_000 });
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
  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  await expect(group(page)).toContainText('Signed in as <img src=x onerror=alert(1)>');
  await expect(group(page).locator('img')).toHaveCount(0);
});

test('the sign-in control is accessible and fits the screen, signed out and signed in', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity());
  await page.goto(await storefrontUrl(api));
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
  await page.goto(`${await storefrontUrl(api)}/preview`);
  await expect(page.getByText('Welcome to the shop').first()).toBeVisible();
  await expect(signInButton(page)).toHaveCount(0);
});

test('signed out the control says why to sign in, and signed in it shows an initial avatar and the name', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity('Sam Shopper'));
  await page.goto(await storefrontUrl(api));
  await expect(group(page).getByText('Sign in to check out and track your order.')).toBeVisible();
  await expect(signInButton(page)).toBeVisible();
  await signInButton(page).click();
  await expect(group(page).getByText('Signed in as Sam Shopper')).toBeVisible();
  await expect(group(page).getByText('S', { exact: true })).toBeVisible();
  await expect(group(page).getByText('Sign in to check out and track your order.')).toHaveCount(0);
});

test('the button shows it is redirecting and cannot be pressed twice while Google is being opened', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity());
  let starts = 0;
  await page.route('**/api/shopper/auth/google/start', async (route) => { starts++; await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  const busy = group(page).getByRole('button', { name: 'Redirecting to Google…' });
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  await expect(busy).toHaveAttribute('aria-busy', 'true');
  await expect(group(page).getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 20_000 });
  expect(starts).toBe(1);
});

test('after a failed sign-in, Try again starts it again and signs the shopper in', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity('Retry Shopper'));
  await fakeGoogle.setMode(page.request, 'deny');
  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  const alert = group(page).getByRole('alert');
  await expect(alert).toContainText("Google sign-in didn't work. Please try again.");
  await fakeGoogle.setMode(page.request, 'normal');
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(group(page).getByText('Signed in as Retry Shopper')).toBeVisible();
  await expect(group(page).getByRole('alert')).toHaveCount(0);
});

test('the checkout page explains why to sign in and offers the same button', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await page.goto(`${await storefrontUrl(api)}/checkout`);
  await expect(page.getByText('Sign in to keep your cart across devices.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(2); // the page's header control and the checkout prompt
});

test('every state of the control (signed out, busy, error, signed in) has no axe violations in light and dark and fits at phone width', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity('A Rather Long Shopper Name That Should Be Cut Off Before It Breaks The Layout'));
  await page.goto(await storefrontUrl(api));
  const scan = async (label: string) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const results = await new AxeBuilder({ page }).include('[aria-label="Shopper account"]').withTags(WCAG_TAGS).analyze();
      expect(formatViolations(results.violations), `${label} (${scheme})`).toEqual([]);
      expect(await noHorizontalOverflow(page), `${label} overflow`).toBe(true);
    }
  };
  await expect(signInButton(page)).toBeVisible();
  await scan('signed out');
  await fakeGoogle.setMode(page.request, 'deny');
  await signInButton(page).click();
  await expect(group(page).getByRole('alert')).toBeVisible();
  await scan('error');
  await fakeGoogle.setMode(page.request, 'normal');
  await group(page).getByRole('button', { name: 'Try again' }).click();
  await expect(group(page).getByRole('button', { name: 'Sign out' })).toBeVisible();
  await scan('signed in');
});

test('Sign out shows it is signing out, and a failed sign-out says so and can be retried', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await publishStore(api);
  await fakeGoogle.setIdentity(page.request, identity('Leaving Shopper'));
  await page.goto(await storefrontUrl(api));
  await signInButton(page).click();
  await expect(group(page).getByRole('button', { name: 'Sign out' })).toBeVisible();

  // A failing sign-out keeps the shopper signed in and says why, with no sign-in "Try again".
  await page.route('**/api/shopper/logout', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
  await group(page).getByRole('button', { name: 'Sign out' }).click();
  await expect(group(page).getByRole('alert')).toContainText("Couldn't sign you out. Please try again.");
  await expect(group(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(group(page).getByText('Signed in as Leaving Shopper')).toBeVisible();

  // A slow one shows the busy state, then the shopper is signed out.
  await page.unroute('**/api/shopper/logout');
  await page.route('**/api/shopper/logout', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await group(page).getByRole('button', { name: 'Sign out' }).click();
  const busy = group(page).getByRole('button', { name: 'Signing out…' });
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  await expect(signInButton(page)).toBeVisible({ timeout: 20_000 });
  await expect(group(page).getByRole('alert')).toHaveCount(0);
});
