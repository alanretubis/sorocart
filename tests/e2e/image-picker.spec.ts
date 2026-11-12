import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickEdit, hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import { noHorizontalOverflow } from './helpers/layout';
import { SELECTABLE_STARTER_IMAGES } from '../../src/lib/starterMedia';
import type { StoreComponent } from '../../src/types/store';

const FIRST = '/media/clothing/product-1.svg';
const SECOND = '/media/sports/hero.svg';
const FIRST_LABEL = 'Clothing — product 1 — shirt';
const SECOND_LABEL = 'Sports — hero — ball';
const image = (): StoreComponent => ({ id: 'image', position: 0, type: 'IMAGE', props: { imageUrl: FIRST, alt: 'Authored picture', caption: 'Kept caption', aspect: '4:3' } });
const opener = (page: Page) => page.getByRole('button', { name: 'Choose starter image' });
const picker = (page: Page) => page.getByRole('region', { name: 'Starter images' });

async function edit(page: Page, type: 'image' | 'hero'): Promise<void> {
  const button = page.getByRole('button', { name: `Edit ${type} block`, exact: true });
  if (await button.getAttribute('aria-expanded') !== 'true') await clickEdit(page, button);
  await expect(opener(page)).toBeVisible();
}

async function loaded(img: Locator): Promise<void> {
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

async function choose(page: Page, label: string): Promise<void> {
  await opener(page).click();
  const radio = picker(page).getByRole('radio', { name: label, exact: true });
  await radio.scrollIntoViewIfNeeded();
  await loaded(radio.locator('xpath=ancestor::label').locator('img'));
  await radio.check();
  await picker(page).getByRole('button', { name: 'Use image' }).click();
  await expect(opener(page)).toBeFocused();
}

test.describe('manual save and publication', () => {
  test.use({ autoSave: false });

  test('Image selection saves, reloads, previews and publishes; later edits stay draft until republished', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await openBuilder(page, 0);
    await page.getByRole('button', { name: 'Add Image', exact: true }).click();
    await edit(page, 'image');
    await page.getByLabel('Alt text', { exact: true }).fill('Authored picture');
    await page.getByLabel('Caption', { exact: true }).fill('Kept caption');
    await choose(page, FIRST_LABEL);
    await expect(page.getByLabel('Image address', { exact: true })).toHaveValue(FIRST);
    await page.getByRole('button', { name: 'Save changes' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await api.readDraft()).components[0]).toMatchObject({ type: 'IMAGE', props: { imageUrl: FIRST, alt: 'Authored picture', caption: 'Kept caption' } });
    await page.reload();
    await edit(page, 'image');
    await expect(page.getByLabel('Image address', { exact: true })).toHaveValue(FIRST);
    await loaded(page.locator(`figure img[src="${FIRST}"]`));
    await page.goto(`/store/${publicKey}/preview`);
    await loaded(page.locator(`figure img[src="${FIRST}"]`));
    await openBuilder(page, 1);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByText('Store published', { exact: true })).toBeVisible();
    await page.goto(`/store/${publicKey}`);
    await loaded(page.getByRole('img', { name: 'Authored picture' }));
    await expect(page.getByRole('img', { name: 'Authored picture' })).toHaveAttribute('src', FIRST);

    await openBuilder(page, 1);
    await edit(page, 'image');
    await choose(page, SECOND_LABEL);
    await page.getByRole('button', { name: 'Save changes' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await api.readDraft()).components[0]).toMatchObject({ props: { imageUrl: SECOND } });
    await page.goto(`/store/${publicKey}`);
    await expect(page.getByRole('img', { name: 'Authored picture' })).toHaveAttribute('src', FIRST);
    await api.publish();
    await page.reload();
    await expect(page.getByRole('img', { name: 'Authored picture' })).toHaveAttribute('src', SECOND);
    await loaded(page.getByRole('img', { name: 'Authored picture' }));
  });

  test('Hero selection persists and its published background loads', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await api.saveDraft({ components: ordered([hero('hero', 'Picker hero')]) });
    await openBuilder(page, 1);
    await edit(page, 'hero');
    await choose(page, SECOND_LABEL);
    await expect(page.getByLabel('Background image address', { exact: true })).toHaveValue(SECOND);
    await page.getByRole('button', { name: 'Save changes' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await api.readDraft()).components[0]).toMatchObject({ type: 'HERO', props: { imageUrl: SECOND, title: 'Picker hero', align: 'center' } });
    await page.reload();
    await edit(page, 'hero');
    await expect(page.getByLabel('Background image address', { exact: true })).toHaveValue(SECOND);
    await page.goto(`/store/${publicKey}/preview`);
    await loaded(page.locator(`img[src="${SECOND}"]`));
    await api.publish();
    await page.goto(`/store/${publicKey}`);
    await loaded(page.locator(`img[src="${SECOND}"]`));
    await expect(page.getByRole('heading', { name: 'Picker hero', exact: true })).toBeVisible();
  });
});

test('all bundled choices are reachable, filtering is staged and the narrow pane never overflows', async ({ owner }) => {
  test.setTimeout(120_000);
  const { page, api } = owner;
  await api.saveDraft({ components: [image()] });
  await openBuilder(page, 1);
  await edit(page, 'image');
  await opener(page).click();
  await expect(picker(page).getByRole('radio')).toHaveCount(65);
  for (const item of SELECTABLE_STARTER_IMAGES) {
    const radio = picker(page).getByRole('radio', { name: item.label, exact: true });
    await radio.scrollIntoViewIfNeeded();
    await loaded(radio.locator('xpath=ancestor::label').locator('img'));
    await radio.check();
    await expect(radio).toBeChecked();
    await expect(page.getByLabel('Image address', { exact: true })).toHaveValue(FIRST);
  }
  expect(await noHorizontalOverflow(page)).toBe(true);
  expect(await picker(page).evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await picker(page).getByRole('button', { name: 'Clothing', exact: true }).click();
  await expect(picker(page).getByRole('radio')).toHaveCount(13);
  await expect(picker(page).getByRole('button', { name: 'Use image' })).toBeDisabled();
  await picker(page).getByRole('button', { name: 'All', exact: true }).click();
  await expect(picker(page).getByRole('button', { name: 'Use image' })).toBeDisabled();
  await picker(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(opener(page)).toBeFocused();
  expect((await api.readDraft()).components).toEqual([image()]);
});

test('hiding settings discards a staged image and reopening reads the saved draft address', async ({ owner }, info) => {
  test.skip(!isDesktop(info), 'The settings overlay hide/show lifecycle is specific to the desktop floating pane.');
  const { page, api } = owner;
  await api.saveDraft({ components: [image()] });
  await openBuilder(page, 1);
  await edit(page, 'image');
  await opener(page).click();
  await picker(page).getByRole('radio', { name: SECOND_LABEL, exact: true }).check();
  await expect(page.getByLabel('Image address', { exact: true })).toHaveValue(FIRST);

  await page.getByRole('button', { name: 'Hide settings panel', exact: true }).click();
  await expect(picker(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show settings panel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Image block settings' })).toBeVisible();
  await expect(opener(page)).toHaveAttribute('aria-expanded', 'false');

  await opener(page).click();
  await expect(picker(page).getByRole('radio', { name: FIRST_LABEL, exact: true })).toBeChecked();
  await expect(picker(page).getByRole('radio', { name: SECOND_LABEL, exact: true })).not.toBeChecked();
  await expect(page.getByLabel('Image address', { exact: true })).toHaveValue(FIRST);
  await picker(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await api.readDraft()).components).toEqual([image()]);
});

test('keyboard filters, radio arrows, apply, Cancel and Escape preserve focus and settings', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: [image()] });
  await openBuilder(page, 1);
  await edit(page, 'image');
  await opener(page).focus();
  await page.keyboard.press('Enter');
  await expect(picker(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(picker(page).getByRole('button', { name: 'All', exact: true })).toBeFocused();
  // Move through the collection controls using only the keyboard.
  await page.keyboard.press('Tab'); // Marketplace
  await page.keyboard.press('Tab'); // Retail
  await page.keyboard.press('Tab'); // Clothing
  await page.keyboard.press('Space');
  await expect(picker(page).getByRole('radio')).toHaveCount(13);
  await page.keyboard.press('Tab'); // Cosmetics
  await page.keyboard.press('Tab'); // Sports
  await page.keyboard.press('Tab'); // Selected Clothing product 1
  await expect(picker(page).getByRole('radio', { name: FIRST_LABEL })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const next = picker(page).getByRole('radio', { name: 'Clothing — product 2 — dress' });
  await expect(next).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(picker(page).getByRole('button', { name: 'Use image' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(opener(page)).toBeFocused();
  await expect(page.getByLabel('Image address', { exact: true })).toHaveValue('/media/clothing/product-2.svg');
  await expect.poll(async () => (await api.readDraft()).components[0]).toMatchObject({ props: { imageUrl: '/media/clothing/product-2.svg' } });

  for (const action of ['Escape', 'Cancel'] as const) {
    await page.keyboard.press('Enter');
    await picker(page).getByRole('radio', { name: SECOND_LABEL }).focus();
    await page.keyboard.press('Space');
    if (action === 'Escape') await page.keyboard.press('Escape');
    else {
      await picker(page).getByRole('button', { name: 'Cancel', exact: true }).focus();
      await expect(picker(page).getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
    }
    await expect(opener(page)).toBeFocused();
    await expect(picker(page)).toHaveCount(0);
    await expect(page.getByLabel('Image address', { exact: true })).toHaveValue('/media/clothing/product-2.svg');
    await expect(page.getByRole('button', { name: 'Edit image block', exact: true })).toHaveAttribute('aria-expanded', 'true');
  }
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Alt text', { exact: true })).toBeFocused();
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('a failed thumbnail cannot be applied and another image recovers', async ({ owner }) => {
  const { page, api } = owner;
  await page.route(`**${FIRST}`, (route) => route.fulfill({ status: 404 }));
  await api.saveDraft({ components: [image()] });
  await openBuilder(page, 1);
  await edit(page, 'image');
  await opener(page).click();
  const broken = picker(page).getByRole('radio', { name: FIRST_LABEL });
  await broken.scrollIntoViewIfNeeded();
  await expect(broken).toBeDisabled();
  await expect(broken).toHaveAccessibleDescription('Image unavailable');
  await expect(picker(page).getByText('Image unavailable')).toBeVisible();
  await expect(picker(page).getByRole('button', { name: 'Use image' })).toBeDisabled();
  await picker(page).getByRole('radio', { name: SECOND_LABEL }).check();
  await picker(page).getByRole('button', { name: 'Use image' }).click();
  await expect(page.getByLabel('Image address', { exact: true })).toHaveValue(SECOND);
});
