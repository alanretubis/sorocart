import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickEdit, hero, openBuilder, ordered } from './helpers/blocks';
import { computedStyle, contrastRatio, parseColor } from './helpers/layout';
import type { StoreComponent } from '../../src/types/store';
import { storefrontUrl } from './helpers/store';

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const IMAGE_URL = 'https://images.test/photo.png';

async function serveImages(page: Page, status: 200 | 404 = 200): Promise<void> {
  await page.route('https://images.test/**', (route) =>
    status === 200 ? route.fulfill({ status, contentType: 'image/png', body: PNG_1X1 }) : route.fulfill({ status }),
  );
}

/** Opens the image block's settings; a block just added from the palette may already have them open. */
async function openImageSettings(page: Page): Promise<void> {
  const edit = page.getByRole('button', { name: 'Edit image block' });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
}

const imageBlock = (id: string, imageUrl: string, alt: string): StoreComponent => ({
  id,
  position: 0,
  type: 'IMAGE',
  props: { imageUrl, alt, caption: '', aspect: 'auto' },
});

const heroWithImage = (id: string, title: string, imageUrl: string): StoreComponent => {
  const base = hero(id, title);
  if (base.type !== 'HERO') throw new Error('expected a hero block');
  return { ...base, props: { ...base.props, imageUrl } };
};

const firstImageUrl = (components: StoreComponent[]): string | undefined => {
  const c = components[0];
  return c?.type === 'IMAGE' ? c.props.imageUrl : undefined;
};

test('an owner adds an image block, publishes, and the public page shows it', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const alt = `Shop front ${publicKey.slice(-8)}`;
  await serveImages(page);
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Image', exact: true }).click();
  await openImageSettings(page);
  await page.getByLabel('Image address', { exact: true }).fill(IMAGE_URL);
  await page.getByLabel('Alt text', { exact: true }).fill(alt);
  await expect.poll(async () => firstImageUrl((await api.readDraft()).components)).toBe(IMAGE_URL);
  await expect(page.getByRole('img', { name: alt })).toBeVisible();

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  const img = page.getByRole('img', { name: alt });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test('a hero background image shows behind readable text', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveImages(page);
  await api.saveDraft({ components: ordered([heroWithImage('h', 'Image hero', IMAGE_URL)]) });
  await page.goto(`${await storefrontUrl(api)}/preview`);

  const heading = page.getByRole('heading', { name: 'Image hero' });
  await expect(heading).toBeVisible();
  const box = heading.locator('..');
  await expect(box.locator('img[aria-hidden="true"]')).toHaveCount(1);

  // Worst case: a pure white image under the overlay, at the overlay's own computed alpha.
  const overlay = parseColor(await computedStyle(box.locator('div.absolute.inset-0'), 'background-color'));
  expect(overlay.a).toBeGreaterThan(0);
  const channel = (c: number) => Math.round(c * overlay.a + 255 * (1 - overlay.a));
  const worst = `rgb(${channel(overlay.r)}, ${channel(overlay.g)}, ${channel(overlay.b)})`;
  expect(contrastRatio(await computedStyle(heading, 'color'), worst)).toBeGreaterThanOrEqual(4.5);
});

test('a hero image that fails to load falls back to the theme colour', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveImages(page, 404);
  await api.saveDraft({ components: ordered([heroWithImage('h', 'Fallback hero', IMAGE_URL)]) });
  await page.goto(`${await storefrontUrl(api)}/preview`);

  const heading = page.getByRole('heading', { name: 'Fallback hero' });
  await expect(heading).toBeVisible();
  const box = heading.locator('..');
  await expect(box.locator('img')).toHaveCount(0);
  // The hero eases its colours, so wait for them to settle.
  await expect
    .poll(async () => contrastRatio(await computedStyle(heading, 'color'), await computedStyle(box, 'background-color')))
    .toBeGreaterThanOrEqual(4.5);
});

test('an image block with an unsafe address is refused and the draft is unchanged', async ({ owner }) => {
  const { page, api } = owner;
  await serveImages(page);
  await api.saveDraft({ components: ordered([imageBlock('i', IMAGE_URL, 'Kept image')]) });
  await openBuilder(page, 1);

  await openImageSettings(page);
  await page.getByLabel('Image address', { exact: true }).fill('javascript:alert(1)');
  // The hint waits until the field is left; the server's refusal shows as soon as the draft saves.
  await page.getByLabel('Image address', { exact: true }).blur();
  await expect(page.getByRole('alert').filter({ hasText: 'Use an address that starts with https://' })).toBeVisible();
  await expect(page.getByText('image address is unsafe')).toBeVisible();
  expect(firstImageUrl((await api.readDraft()).components)).toBe(IMAGE_URL);
});

test('an image block whose image fails shows its alt text', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveImages(page, 404);
  await api.saveDraft({ components: ordered([imageBlock('i', IMAGE_URL, 'Missing picture')]) });
  await api.publish();
  await page.goto(await storefrontUrl(api));

  await expect(page.getByText('Missing picture', { exact: true })).toBeVisible();
  await expect(page.locator('figure img')).toHaveCount(0);
});

test('an image with an address but no alt text gets a nudge until alt text is added', async ({ owner }) => {
  const { page, api } = owner;
  await serveImages(page);
  await api.saveDraft({ components: ordered([imageBlock('i', IMAGE_URL, '')]) });
  await openBuilder(page, 1);
  await openImageSettings(page);
  const nudge = page.getByText(/Describe the image for people who can.t see it/);
  await expect(nudge).toBeVisible();
  await expect(page.getByLabel('Alt text', { exact: true })).toHaveAccessibleDescription(/Describe the image/);
  await page.getByLabel('Alt text', { exact: true }).fill('A red mug');
  await expect(nudge).toHaveCount(0);
});

test('a half-typed image address is not flagged until the field is left', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([imageBlock('i', '', '')]) });
  await openBuilder(page, 1);
  await openImageSettings(page);
  const address = page.getByLabel('Image address', { exact: true });
  await address.focus();
  await page.keyboard.type('ht');
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Use an address that starts with https://')).toHaveCount(0);
  await address.blur();
  await expect(page.getByText('Use an address that starts with https://')).toBeVisible();
  await address.fill(IMAGE_URL);
  await expect(page.getByText('Use an address that starts with https://')).toHaveCount(0);
});
