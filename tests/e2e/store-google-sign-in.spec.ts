import { expect, test, requireBaseUrl } from './fixtures';
import { openStoreSettings } from './helpers/builder';
import { newShopperContext, publishShop, shopperGroup, signInShopper } from './helpers/shopper';
import { storefrontUrl } from './helpers/store';

const settingsPath = '/api/store/google-sign-in';
const clientId = 'merchant-test.apps.googleusercontent.com';
const clientSecret = 'store-test-secret';

test('a store owner sets Google credentials and can turn the shopper button off', async ({ owner, request, browser, baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const origin = requireBaseUrl(baseURL);
  const { api, page, publicKey } = owner;
  await publishShop(api, [{ name: 'Test mug' }]);
  expect((await request.get(settingsPath)).status()).toBe(401);
  expect((await request.put(settingsPath, { data: { clientId, clientSecret } })).status()).toBe(401);

  await page.goto('/');
  const dialog = await openStoreSettings(page, 'Sign-in');
  await expect(dialog.getByLabel('Authorized redirect URI')).toHaveValue(`${origin}/api/shopper/auth/google/callback`);
  await dialog.getByLabel('Google client ID').fill(clientId);
  await dialog.getByLabel('Google client secret').fill(clientSecret);
  await dialog.getByRole('button', { name: 'Save Google credentials' }).click();
  await expect(dialog.getByText('Google sign-in settings saved.')).toBeVisible();
  await expect(dialog.getByLabel('Google client secret')).toHaveValue('');

  const settings = await api.request.get(settingsPath);
  expect(settings.headers()['cache-control']).toBe('private, no-store');
  expect(await settings.text()).not.toContain(clientSecret);
  const start = await request.post('/api/shopper/auth/google/start', { data: { store: publicKey } });
  expect(new URL((await start.json()).authorizeUrl).searchParams.get('client_id')).toBe(clientId);

  const context = await newShopperContext(browser, origin, testInfo.project.use);
  try {
    const shopper = await context.newPage();
    await shopper.goto(await storefrontUrl(api));
    await signInShopper(shopper);
    await dialog.getByRole('button', { name: 'Turn off Google sign-in' }).click();
    await dialog.getByRole('button', { name: 'Confirm turn off' }).click();
    await expect(dialog.getByText('Google sign-in turned off for this store.')).toBeVisible();

    await context.clearCookies();
    await shopper.reload();
    await expect(shopperGroup(shopper).getByRole('button', { name: 'Continue with email' })).toBeVisible();
    await expect(shopperGroup(shopper).getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
    expect((await request.post('/api/shopper/auth/google/start', { data: { store: publicKey } })).status()).toBe(503);
  } finally { await context.close(); }
});
