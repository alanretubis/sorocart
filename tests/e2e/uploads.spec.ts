import AxeBuilder from '@axe-core/playwright';
import { expect, test, withOwner, requireBaseUrl } from './fixtures';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { hero, openBuilder, ordered } from './helpers/blocks';
import { seedUpload, uploadKeys } from './helpers/db';
import { noHorizontalOverflow } from './helpers/layout';
import { publishShop } from './helpers/shopper';

// Picture uploads against a local stand-in for R2 that checks every signature (helpers/fakeR2Server.mjs).

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const picture = (name = 'mug.png') => ({ name, mimeType: 'image/png', buffer: PNG });
const MB = 1024 * 1024;

test('an owner uploads a picture for a product, sees it saved, and deletes it', async ({ owner }) => {
  const { page, api } = owner;
  await publishShop(api, [{ name: 'Mug', priceAmount: 2.5, inventory: 5 }]);
  const [{ id: storeId }] = (await (await api.request.get('/api/stores')).json()).stores;
  await page.goto('/products');
  await page.getByRole('button', { name: 'Edit Mug' }).click();
  await page.getByRole('button', { name: 'Upload or choose a picture' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your pictures' });
  await expect(dialog.getByText('No pictures yet.')).toBeVisible();

  // Refused in the browser, with nothing sent.
  await dialog.getByLabel('Picture file').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(dialog.getByRole('alert')).toHaveText('Choose a JPG, PNG, WebP or GIF picture.');
  expect(await uploadKeys(storeId)).toEqual([]);

  await dialog.getByLabel('Picture file').setInputFiles(picture());
  await expect(dialog).toBeHidden();
  const address = page.getByLabel('Image URL');
  await expect(address).toHaveValue(new RegExp(`^http://localhost:3104/pictures/stores/${storeId}/[0-9a-f-]+\\.png$`));
  const url = await address.inputValue();
  expect((await page.request.get(url)).headers()['content-type']).toBe('image/png');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('img', { name: 'Mug' })).toHaveAttribute('src', url);

  await page.getByRole('button', { name: 'Upload or choose a picture' }).click();
  const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(WCAG_TAGS).analyze();
  expect(formatViolations(violations)).toEqual([]);
  expect(await noHorizontalOverflow(page)).toBe(true);
  await dialog.getByRole('button', { name: 'Delete mug.png' }).click();
  await dialog.getByRole('button', { name: 'Delete mug.png for good' }).click();
  await expect(dialog.getByText('No pictures yet.')).toBeVisible();
  expect((await page.request.get(url)).status()).toBe(404);
  expect(await uploadKeys(storeId)).toEqual([]);
});

test('an uploaded picture can be used in a block from the builder', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([hero('h1', 'Welcome')]) });
  await openBuilder(page, 1);
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  const open = page.getByRole('button', { name: 'Upload or choose a picture' });
  await expect(open).toHaveAccessibleDescription('Background image address');
  await open.click();
  await page.getByRole('dialog', { name: 'Your pictures' }).getByLabel('Picture file').setInputFiles(picture('banner.png'));
  await expect(page.getByLabel('Background image address')).toHaveValue(/^http:\/\/localhost:3104\/pictures\/stores\//);
});

test('storage, type, size and ownership are enforced by the server, and deleting the account deletes the files', async ({ owner, playwright, baseURL }) => {
  const { api } = owner;
  await publishShop(api, [{ name: 'Mug', priceAmount: 2.5, inventory: 5 }]);
  const [{ id: storeId }] = (await (await api.request.get('/api/stores')).json()).stores;
  const start = (data: Record<string, unknown>, request = api.request) => request.post('/api/store/uploads', { data: { storeId, name: 'a.png', contentType: 'image/png', size: PNG.length, ...data } });

  expect((await start({ contentType: 'image/svg+xml' })).status()).toBe(400);
  expect((await start({ size: 5 * MB + 1 })).status()).toBe(400);

  const started = await start({});
  expect(started.status()).toBe(201);
  const { id, uploadUrl } = await started.json();
  // Not up yet, so it cannot be confirmed.
  expect((await api.request.post(`/api/store/uploads/${id}`)).status()).toBe(409);
  // The link takes only the file that was allowed.
  expect((await api.request.put(uploadUrl, { headers: { 'Content-Type': 'image/png' }, data: Buffer.concat([PNG, PNG]) })).status()).toBe(403);
  expect((await api.request.put(uploadUrl, { headers: { 'Content-Type': 'text/html' }, data: PNG })).status()).toBe(403);

  await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (other) => {
    expect((await start({}, other.api.request)).status()).toBe(404);
    expect((await other.api.request.post(`/api/store/uploads/${id}`)).status()).toBe(404);
    expect((await other.api.request.delete(`/api/store/uploads/${id}`)).status()).toBe(404);
  });

  expect((await api.request.put(uploadUrl, { headers: { 'Content-Type': 'image/png' }, data: PNG })).status()).toBe(200);
  const { upload } = await (await api.request.post(`/api/store/uploads/${id}`)).json();
  expect((await api.request.get(upload.url)).status()).toBe(200);

  // No plan applies in this run, so the largest plan's 2 GB is the limit.
  await seedUpload(storeId, 2047 * MB);
  const full = await start({ size: 2 * MB });
  expect(full.status()).toBe(409);
  expect((await full.json()).error).toBe('Your account can store 2 GB of files. Delete some pictures to add more.');

  expect((await api.request.delete('/api/account', { data: { confirm: 'DELETE' } })).status()).toBe(200);
  expect((await api.request.get(upload.url)).status()).toBe(404);
  expect(await uploadKeys(storeId)).toEqual([]);
});
