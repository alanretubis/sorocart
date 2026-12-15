import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { Page } from '@playwright/test';
import { expect, requireBaseUrl, test, withOwner } from './fixtures';
import { emailedCode, signInByEmail } from './helpers/admin';
import { DEFAULT_THEME } from '../../src/lib/themePresets';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { hero, ordered } from './helpers/blocks';
import { deleteAccountByEmail, deletePlatformAdminAccount, expireSessionsByEmail, seedPlatformAdmin } from './helpers/db';
import { fakeGoogle } from './helpers/fakeGoogle';
import { noHorizontalOverflow } from './helpers/layout';
import { installWallet } from './helpers/wallet';
import { shortAddress } from '../../src/lib/shortAddress';

// Owner accounts: sign-up and sign-in by emailed code, Google or wallet; the wallet asked for at publish;
// account settings; and the results Google sends the owner back with.

const uniqueEmail = (what: string) => `${what}-${randomUUID()}@example.com`;
const CONFLICT = 'This wallet is linked to another SoroCart account. Sign in with it instead.';

async function expectAccessible(page: Page): Promise<void> {
  expect(formatViolations(await unexpectedViolations(page, 'builder', KNOWN_EXCEPTIONS))).toEqual([]);
}

/** Signs in on the landing page with an emailed code and waits for the builder. `scan` also checks the code form's
 *  accessibility: the first test does, so the others do not repeat the same slow scan. */
async function signUpByEmail(page: Page, email: string, { scan = false } = {}): Promise<void> {
  await page.goto('/');
  const choices = page.locator('#sign-in');
  await choices.getByLabel('Email address').fill(email);
  await choices.getByRole('button', { name: 'Email me a code' }).click();
  const code = choices.getByLabel(`Enter the 8-digit code we emailed to ${email}`);
  await expect(code).toBeVisible();
  if (scan) await expectAccessible(page);
  await code.fill(await emailedCode(page.request, email));
  await choices.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
}

async function openAccountSettings(page: Page, chipName: string | RegExp) {
  await page.getByRole('banner').getByRole('button', { name: chipName }).click();
  await page.getByRole('menuitem', { name: 'Account settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Account settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const session = async (page: Page) => (await (await page.request.get('/api/auth/session')).json()).account;

test('a new owner signs up with an emailed code, builds a store, is asked for a wallet at publish, connects it and publishes', async ({ page }) => {
  const email = uniqueEmail('owner');
  const key = Keypair.random();
  try {
    await installWallet(page, key);
    await signUpByEmail(page, email, { scan: true });
    await expect(page.getByRole('banner').getByRole('button', { name: email })).toBeVisible();
    expect(await session(page)).toMatchObject({ email, wallet: null, method: 'EMAIL' });

    // Build: the empty store's starting point. Auto-save is off by default, so nothing is saved yet: the first
    // Save and publish makes the store, and must still go on to ask for the wallet.
    const start = page.getByRole('region', { name: 'Choose a starting point' });
    await start.getByRole('button', { name: 'Apply' }).click();
    await expect(start).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]store=/);

    await page.getByRole('button', { name: 'Save and publish' }).click();
    const step = page.getByRole('dialog', { name: 'Connect a wallet to publish' });
    await expect(step).toBeVisible();
    await expect(step).toContainText('Payments for your stores go to this wallet. You connect it once for your account.');
    await expectAccessible(page);
    expect(await noHorizontalOverflow(page)).toBe(true);
    await expect(page).toHaveURL(/[?&]store=/);

    // Closing the step gives keyboard focus back to Publish, which asks again.
    await page.keyboard.press('Escape');
    await expect(step).toBeHidden();
    const publish = page.getByRole('button', { name: 'Publish', exact: true });
    await expect(publish).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(step).toBeVisible();

    await step.getByRole('button', { name: 'Connect wallet' }).click();
    await expect(step).toBeHidden();
    await expect(page.getByText('Store published', { exact: true })).toBeVisible();
    await expect(publish).toBeFocused();
    await expect(page.getByRole('group', { name: 'Publish' }).getByRole('status')).toContainText('Last published:');
    // Same account and session; the wallet is now the account's, shown in the header.
    expect(await session(page)).toMatchObject({ email, wallet: key.publicKey(), method: 'EMAIL' });
    await expect(page.getByRole('banner').getByRole('button', { name: shortAddress(key.publicKey()) })).toBeVisible();
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('Google sign-up via the fake Google server; a refused Google sign-in says so', async ({ page }) => {
  const email = uniqueEmail('google');
  try {
    const google = page.context().request;
    await fakeGoogle.setMode(google, 'deny');
    await page.goto('/');
    await page.locator('#sign-in').getByRole('link', { name: 'Continue with Google' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toHaveText("We couldn't sign you in. Please try again.");
    await expect(page).toHaveURL(/\/$/);
    await expectAccessible(page);

    await fakeGoogle.setMode(google, 'normal');
    await fakeGoogle.setIdentity(google, { sub: `sub-${randomUUID()}`, email, name: 'Google Owner' });
    await page.locator('#sign-in').getByRole('link', { name: 'Continue with Google' }).click();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    expect(await session(page)).toMatchObject({ email, wallet: null, method: 'GOOGLE', google: true });

    const settings = await openAccountSettings(page, email);
    await expect(settings.getByRole('group', { name: 'Email' })).toContainText(email);
    await expect(settings.getByRole('group', { name: 'Google' })).toContainText('Connected');
    await expect(settings.getByRole('group', { name: 'Wallet' }).getByRole('button', { name: 'Connect wallet' })).toBeVisible();
    await expectAccessible(page);
    expect(await noHorizontalOverflow(page)).toBe(true);
  } finally {
    await fakeGoogle.setMode(page.context().request, 'normal');
    await deleteAccountByEmail(email);
  }
});

test('a wallet owner still signs in with the wallet and sees their stores, then adds an email and Google', async ({ page, playwright, baseURL }) => {
  const email = uniqueEmail('wallet-owner');
  try {
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async ({ keypair, publicKey, api }) => {
      await api.saveDraft({ components: ordered([hero('h', `Wallet owner store ${publicKey.slice(-6)}`)]) });
      await installWallet(page, keypair);
      await page.goto('/');
      await page.locator('#sign-in').getByRole('button', { name: 'Connect a wallet' }).click();
      await expect(page.getByText(`Wallet owner store ${publicKey.slice(-6)}`, { exact: true })).toBeVisible();
      expect(await session(page)).toMatchObject({ wallet: publicKey, method: 'WALLET', email: null });

      const settings = await openAccountSettings(page, shortAddress(publicKey));
      await expect(settings.getByRole('group', { name: 'Wallet' })).toContainText(publicKey);
      await settings.getByRole('button', { name: 'Add email' }).click();
      await settings.getByLabel('Email address').fill(email);
      await settings.getByRole('button', { name: 'Email me a code' }).click();
      const linkCode = settings.getByLabel(`Enter the 8-digit code we emailed to ${email}`);
      await expect(linkCode).toBeVisible();
      await linkCode.fill(await emailedCode(page.request, email));
      await settings.getByRole('button', { name: 'Add email' }).click();
      // The code field's label names the address too, so the form has to close before the address means it was added.
      await expect(linkCode).toBeHidden();
      await expect(settings.getByRole('group', { name: 'Email' })).toContainText(email);
      // Linking kept the wallet session.
      expect(await session(page)).toMatchObject({ wallet: publicKey, method: 'WALLET', email });

      // Google for another address is refused with its copy, and the owner is still signed in.
      await fakeGoogle.setIdentity(page.context().request, { sub: `sub-${randomUUID()}`, email: uniqueEmail('other') });
      await settings.getByRole('link', { name: 'Connect Google' }).click();
      await expect(page.getByRole('main').getByRole('alert')).toHaveText('Use the Google account for your SoroCart email.');
      await expect(page.getByRole('banner').getByRole('button', { name: shortAddress(publicKey) })).toBeVisible();

      // Google for the account's email connects, and the owner lands signed in with a confirmation.
      await fakeGoogle.setIdentity(page.context().request, { sub: `sub-${randomUUID()}`, email });
      const again = await openAccountSettings(page, shortAddress(publicKey));
      await again.getByRole('link', { name: 'Connect Google' }).click();
      await expect(page.getByRole('main').getByRole('status').filter({ hasText: 'Google is now connected to your account.' })).toBeVisible();
      await expect(page.getByText(`Wallet owner store ${publicKey.slice(-6)}`, { exact: true })).toBeVisible();
      await expect(page).not.toHaveURL(/account=/);
      expect(await session(page)).toMatchObject({ google: true, method: 'WALLET' });
      await expectAccessible(page);
    });
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('linking a wallet owned by another account shows the conflict copy', async ({ page, playwright, baseURL }) => {
  const email = uniqueEmail('linker');
  try {
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async ({ keypair, api }) => {
      // The other account has a store, so its wallet never moves.
      await api.saveDraft({ components: ordered([hero('h', 'Other owner')]) });
      await installWallet(page, keypair);
      await signUpByEmail(page, email);
      const settings = await openAccountSettings(page, email);
      await settings.getByRole('group', { name: 'Wallet' }).getByRole('button', { name: 'Connect wallet' }).click();
      await expect(settings.getByRole('group', { name: 'Wallet' }).getByRole('alert')).toHaveText(CONFLICT);
      await expectAccessible(page);
      expect(await session(page)).toMatchObject({ email, wallet: null, method: 'EMAIL' });
    });
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('the header Sign in dialog signs an owner in and keeps keyboard focus', async ({ page }) => {
  const email = uniqueEmail('header');
  try {
    await page.goto('/');
    const signIn = page.getByRole('banner').getByRole('button', { name: 'Sign in' });
    await signIn.click();
    const dialog = page.getByRole('dialog', { name: 'Sign in to SoroCart' });
    await expect(dialog.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Connect a wallet' })).toBeVisible();
    await expectAccessible(page);
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(signIn).toBeFocused();

    await signIn.click();
    await dialog.getByLabel('Email address').fill(email);
    await dialog.getByRole('button', { name: 'Email me a code' }).click();
    const code = dialog.getByLabel(`Enter the 8-digit code we emailed to ${email}`);
    await expect(code).toBeVisible();
    await code.fill(await emailedCode(page.request, email));
    await dialog.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    await expect(dialog).toBeHidden();
    const account = page.getByRole('banner').getByRole('button', { name: email });
    await expect(account).toBeFocused();

    const settings = await openAccountSettings(page, email);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(account).toBeFocused();
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('connecting a Google account whose email another account uses says so', async ({ page, playwright, baseURL }) => {
  const taken = uniqueEmail('taken');
  const base = requireBaseUrl(baseURL);
  const other = await playwright.request.newContext({ baseURL: base });
  try {
    await signInByEmail(other, taken, base);
    await withOwner({ playwright, baseURL: base }, async ({ keypair, publicKey }) => {
      await installWallet(page, keypair);
      await page.goto('/');
      await page.locator('#sign-in').getByRole('button', { name: 'Connect a wallet' }).click();
      const settings = await openAccountSettings(page, shortAddress(publicKey));
      await fakeGoogle.setIdentity(page.context().request, { sub: `sub-${randomUUID()}`, email: taken });
      await settings.getByRole('link', { name: 'Connect Google' }).click();
      await expect(page.getByRole('main').getByRole('alert')).toHaveText('This email is already used by another SoroCart account.');
      await expect(page).not.toHaveURL(/account=/);
      expect(await session(page)).toMatchObject({ wallet: publicKey, email: null, google: false });

      // A refused Google link is about Google, not about signing in: the owner still is.
      await fakeGoogle.setMode(page.context().request, 'deny');
      const again = await openAccountSettings(page, shortAddress(publicKey));
      await again.getByRole('link', { name: 'Connect Google' }).click();
      await expect(page.getByRole('main').getByRole('alert')).toHaveText("We couldn't connect Google. Please try again.");
      await expectAccessible(page);
    });
  } finally {
    await fakeGoogle.setMode(page.context().request, 'normal');
    await other.dispose();
    await deleteAccountByEmail(taken);
  }
});

test('an expired email session signs in again in place: the edits stay and can be saved', async ({ page }) => {
  const email = uniqueEmail('expired');
  try {
    await signUpByEmail(page, email);
    const start = page.getByRole('region', { name: 'Choose a starting point' });
    await start.getByRole('button', { name: 'Apply' }).click();
    await expect(start).toBeHidden();
    const blocks = await page.locator('[data-block-cell]').count();
    expect(blocks).toBeGreaterThan(0);

    await expireSessionsByEmail(email);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    const alert = page.getByRole('banner').getByRole('alert');
    await expect(alert).toHaveText('Your session expired. Choose Sign in again in the account menu, then retry saving. Your edits are still on screen.');
    // The message takes its own line, so it does not cover Save.
    await page.getByRole('button', { name: 'Save changes', exact: true }).click({ trial: true });
    await page.getByRole('banner').getByRole('button', { name: email }).click();
    await expect(page.getByRole('menuitem', { name: 'Verify wallet' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Sign in again' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign in again' });
    await dialog.getByRole('button', { name: 'Email me a code' }).click();
    const code = dialog.getByLabel(`Enter the 8-digit code we emailed to ${email}`);
    await expect(code).toBeVisible();
    await expectAccessible(page);
    await code.fill(await emailedCode(page.request, email));
    await dialog.getByRole('button', { name: 'Sign in' }).click();
    await expect(dialog).toBeHidden();
    await expect(alert).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('button', { name: email })).toBeFocused();

    await expect(page.locator('[data-block-cell]')).toHaveCount(blocks);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(async () => (await (await page.request.get('/api/store/layout')).json()).layout?.length).toBe(blocks);
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('a tab left open on one account never writes to the account another tab signed in to', async ({ page, context, baseURL }) => {
  const emailA = uniqueEmail('tab-a');
  const emailB = uniqueEmail('tab-b');
  const headers = { Origin: new URL(requireBaseUrl(baseURL)).origin };
  const message = 'You are now signed in to a different account. Reload this page to continue.';
  try {
    // Tab 1: account A has no store yet, and edits that are not saved.
    await signUpByEmail(page, emailA);
    const start = page.getByRole('region', { name: 'Choose a starting point' });
    await start.getByRole('button', { name: 'Apply' }).click();
    await expect(start).toBeHidden();
    const blocks = await page.locator('[data-block-cell]').count();
    expect(blocks).toBeGreaterThan(0);

    // Same browser: A signs out and B signs in, so the cookie both tabs send is B's. B has a store. Through the API:
    // other tests cover these screens.
    const signedOut = await context.request.post('/api/auth/logout', { headers });
    expect(signedOut.ok()).toBe(true);
    await signInByEmail(context.request, emailB, requireBaseUrl(baseURL));
    const saved = await context.request.post('/api/store/layout', { headers, data: { layout: ordered([hero('h', "B's own store")]), theme: DEFAULT_THEME } });
    expect(saved.ok()).toBe(true);
    const draftOfB = async () => (await context.request.get('/api/store/layout')).json();
    const before = await draftOfB();
    expect(before.layout).toHaveLength(1);

    // Tab 1 saves, then tries to publish.
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    const main = page.getByRole('main');
    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/store/layout');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await answered;
    // First of all: A's save did not replace B's stored draft.
    expect(await draftOfB()).toEqual(before);
    await expect(main.getByRole('alert').filter({ hasText: message })).toBeVisible();
    await expect(page.locator('[data-block-cell]')).toHaveCount(blocks);
    await expect(page.getByRole('banner').getByRole('button', { name: emailA })).toBeVisible();
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Save and publish' }).click();
    await expect(page.getByRole('group', { name: 'Publish' }).getByRole('alert')).toHaveText("Your latest changes couldn't be saved, so nothing was published.");
    expect(writes).toEqual(['POST /api/store/layout', 'POST /api/store/layout']);

    // Nothing of A's reached B, and A still has no store.
    expect(await draftOfB()).toEqual(before);
    const second = await context.newPage();
    await second.goto('/');
    await expect(second.getByRole('banner').getByRole('button', { name: emailB })).toBeVisible();
    await expect(second.getByText("B's own store", { exact: true })).toBeVisible();
    await expect(page.locator('[data-block-cell]')).toHaveCount(blocks);
    await expect(page).not.toHaveURL(/[?&]store=/);
  } finally {
    await deleteAccountByEmail(emailA);
    await deleteAccountByEmail(emailB);
  }
});

test('Connect Google from a tab left open on another account links nothing and says so', async ({ page, context, playwright, baseURL }) => {
  const emailA = uniqueEmail('google-a');
  try {
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async ({ keypair, publicKey }) => {
      // An email no account uses, so nothing but the account check stops this link.
      await fakeGoogle.setIdentity(context.request, { sub: `sub-${randomUUID()}`, email: uniqueEmail('google-unused'), name: 'Account A' });
      await signUpByEmail(page, emailA);
      const settings = await openAccountSettings(page, emailA);

      // The other tab signs in to a wallet-only account, which would accept any Google account.
      const second = await context.newPage();
      await installWallet(second, keypair);
      await second.goto('/');
      await second.getByRole('banner').getByRole('button', { name: emailA }).click();
      await second.getByRole('menuitem', { name: 'Sign out' }).click();
      await second.locator('#sign-in').getByRole('button', { name: 'Connect a wallet' }).click();
      await expect(second.getByRole('banner').getByRole('button', { name: shortAddress(publicKey) })).toBeVisible();

      await settings.getByRole('link', { name: 'Connect Google' }).click();
      const main = page.getByRole('main');
      await expect(main.getByRole('alert').or(main.getByRole('status')).filter({ hasText: 'Google' })).toBeVisible();
      // First of all: the other account did not get this Google account.
      expect(await session(page)).toMatchObject({ wallet: publicKey, email: null, google: false });
      await expect(main.getByRole('alert')).toHaveText("You are now signed in to a different account, so Google wasn't connected.");
      await expect(page).not.toHaveURL(/account=/);
      await expectAccessible(page);
    });
  } finally {
    await deleteAccountByEmail(emailA);
  }
});

test('publishing from the preview page without a wallet says to connect one in the builder', async ({ page, baseURL }) => {
  const email = uniqueEmail('preview');
  const headers = { Origin: new URL(requireBaseUrl(baseURL)).origin };
  try {
    await signUpByEmail(page, email);
    const saved = await page.request.post('/api/store/layout', { headers, data: { layout: ordered([hero('h', 'Preview me')]), theme: DEFAULT_THEME } });
    expect(saved.ok()).toBe(true);
    const { stores } = await (await page.request.get('/api/stores')).json() as { stores: { handle: string }[] };
    await page.goto(`/s/${stores[0].handle}/preview`);
    await page.getByRole('button', { name: 'Publish Now' }).click();
    await expect(page.getByText('Connect a wallet to publish. Open the builder to connect one.')).toBeVisible();
    expect(formatViolations(await unexpectedViolations(page, 'preview', KNOWN_EXCEPTIONS))).toEqual([]);
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('an owner with no wallet opens orders, products and discounts, and enters a receiving address', async ({ page }) => {
  const email = uniqueEmail('pages');
  const address = Keypair.random().publicKey();
  try {
    await signUpByEmail(page, email);

    await page.goto('/orders');
    await page.getByRole('button', { name: 'Payment settings' }).click();
    await expect(page.getByText('No receiving address is set yet. Enter one here, or connect a wallet to your account.')).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expectAccessible(page);
    await page.getByLabel('Receiving address').fill(address);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Payment address saved')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Payment settings' }).click();
    await expect(page.getByLabel('Receiving address')).toHaveValue(address);
    await expect(page.getByRole('button', { name: "Use my account's wallet" })).toHaveCount(0);

    await page.goto('/products');
    await expect(page.getByRole('form', { name: 'Add a product' })).toBeVisible();
    await expectAccessible(page);
    await page.goto('/discounts');
    await expect(page.getByRole('heading', { name: 'New code' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expectAccessible(page);
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('a store list or product list that cannot be loaded says so and can be retried', async ({ page, baseURL }) => {
  const email = uniqueEmail('load-failed');
  try {
    await signUpByEmail(page, email);
    const saved = await page.request.post('/api/store/layout', {
      headers: { Origin: new URL(requireBaseUrl(baseURL)).origin },
      data: { layout: ordered([hero('h', 'Retry store')]), theme: DEFAULT_THEME },
    });
    expect(saved.ok()).toBe(true);

    // A store list that cannot be loaded is a failure with a retry, not an owner without products.
    await page.route('**/api/stores', (route) => route.fulfill({ status: 500, json: { error: 'Internal Server Error' } }));
    await page.goto('/products');
    const failed = page.getByRole('main').getByRole('alert');
    await expect(failed).toContainText("We couldn't load your stores.");
    await expect(page.getByRole('form', { name: 'Add a product' })).toHaveCount(0);
    await expectAccessible(page);
    await page.unroute('**/api/stores');
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('form', { name: 'Add a product' })).toBeVisible();

    // The same for a product list that cannot be loaded.
    await page.route('**/api/store/products?*', (route) => route.fulfill({ status: 500, json: { error: 'Internal Server Error' } }));
    await page.reload();
    await expect(failed).toContainText("We couldn't load your products.");
    await expectAccessible(page);
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(failed).toContainText("That didn't work.");
    await page.unroute('**/api/store/products?*');
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('form', { name: 'Add a product' })).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
  } finally {
    await deleteAccountByEmail(email);
  }
});

test('admin signs in with an emailed code; a wallet session on the same account is refused', async ({ page }) => {
  const email = uniqueEmail('admin');
  const key = Keypair.random();
  await seedPlatformAdmin(email, key.publicKey());
  try {
    // The admin account's wallet signs in to the owner builder, but not to the admin pages.
    await installWallet(page, key);
    await page.goto('/');
    await page.locator('#sign-in').getByRole('button', { name: 'Connect a wallet' }).click();
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByRole('main').getByRole('alert')).toContainText('does not have platform admin access');

    const signIn = page.getByRole('region', { name: 'Sign in by email' });
    await signIn.getByLabel('Admin email address').fill(email);
    await signIn.getByRole('button', { name: 'Email me a code' }).click();
    const code = signIn.getByLabel('Sign-in code');
    await expect(code).toBeVisible();
    await code.fill(await emailedCode(page.request, email));
    await signIn.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Merchant stores' })).toBeVisible();
  } finally {
    await deletePlatformAdminAccount(email);
  }
});
