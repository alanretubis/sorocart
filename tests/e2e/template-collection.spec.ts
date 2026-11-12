import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { hideSettingsPanel, openBuilder } from './helpers/blocks';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';

/**
 * Every store-type template, by what a shopper sees first. The hero titles are stated here rather than
 * imported from src/lib/templates.ts, so a changed title is a visible change to this spec too.
 * Later templates append a row.
 */
const TEMPLATES: readonly { id: string; name: string; heroTitle: string }[] = [
  { id: 'marketplace', name: 'Marketplace', heroTitle: 'Everything you need, delivered' },
  { id: 'retail', name: 'Retail', heroTitle: 'Good things for every day' },
  { id: 'clothing', name: 'Clothing', heroTitle: 'Clothes you will love to wear' },
  { id: 'cosmetics', name: 'Cosmetics', heroTitle: 'Care for your skin, every day' },
  { id: 'sports', name: 'Sports', heroTitle: 'Gear up and get moving' },
];

/**
 * The one known exception a published template Home may show: A11Y-001 (the app-wide viewport meta).
 * Each template applies with its samples, so its product grids and rows are never empty and A11Y-004
 * (the empty product grid) must not be accepted here; the rest are builder-only.
 */
const STOREFRONT_EXCEPTIONS = KNOWN_EXCEPTIONS.filter((e) => e.id === 'A11Y-001');

// Retail's eight sample names (src/lib/templates.ts), stated here rather than imported.
const RETAIL_SAMPLES = [
  'Sample: Everyday tote',
  'Sample: Gift hamper',
  'Sample: Store voucher',
  'Sample: Weekly shop bundle',
  'Sample: Paper shopping bag',
  'Sample: Gift wrap set',
  'Sample: Luggage tag set',
  'Sample: Pantry basket',
];


/** Requests for bundled pictures that failed or answered with an error, collected from now on. */
function watchMedia(page: Page): string[] {
  const failed: string[] = [];
  page.on('requestfailed', (req) => {
    if (req.url().includes('/media/')) failed.push(`${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
  });
  page.on('response', (res) => {
    if (res.url().includes('/media/') && res.status() >= 400) failed.push(`${res.url()} (${res.status()})`);
  });
  return failed;
}

const productNames = async (page: Page, publicKey: string): Promise<string[]> => {
  const res = await page.request.get(`/api/store/products?publicKey=${publicKey}`);
  return ((await res.json()) as { products: { name: string }[] }).products.map((p) => p.name).sort();
};

const productCount = async (page: Page, publicKey: string): Promise<number> => (await productNames(page, publicKey)).length;

/** Picks a template in the empty store's picker, by the start of its radio's name. */
async function chooseTemplate(page: Page, name: string) {
  await openBuilder(page, 0);
  await hideSettingsPanel(page);
  const section = page.getByRole('region', { name: 'Choose a starting point' });
  // The radio's name starts with the template name, so the name is matched literally.
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await section.getByRole('radio', { name: new RegExp(`^${escaped}\\b`) }).check();
  return section;
}

/** Applies the template on an empty store through the picker, with its sample products, and publishes. */
async function applyAndPublish(page: Page, api: StoreApi, name: string): Promise<void> {
  const section = await chooseTemplate(page, name);
  await expect(section.getByRole('checkbox', { name: 'Add sample products' })).toBeChecked();
  await section.getByRole('button', { name: 'Apply' }).click();
  await expect(section).toBeHidden();
  await expect(page.getByText('Added 8 sample products')).toBeVisible();
  await expect.poll(() => productCount(page, api.publicKey)).toBe(8);
  // The draft is saved once the layout from the template is stored.
  await expect.poll(async () => (await api.readDraft()).components.length).toBeGreaterThan(0);
  await api.publish();
}

/** The template's Home on the public store page: hero, a loaded promo picture, no sideways scroll, axe clean. */
async function expectTemplateApplies(page: Page, api: StoreApi, templateId: string): Promise<void> {
  const row = TEMPLATES.find((t) => t.id === templateId);
  if (!row) throw new Error(`no row for template ${templateId}`);
  const { publicKey } = api;
  await applyAndPublish(page, api, row.name);
  const failedMedia = watchMedia(page);

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/store/${publicKey}`);
    await expect(page.getByRole('heading', { name: row.heroTitle, level: 1 })).toBeVisible();
    await expect(page.getByText(/^Loading (store|products)\.\.\.$/)).toHaveCount(0);

    // The promo pictures load lazily, so each is brought on screen before it is checked.
    const promos = page.locator(`[data-row-card] img[src^="/media/${row.id}/promo-"]`);
    await expect(promos).toHaveCount(4);
    const first = promos.first();
    await first.scrollIntoViewIfNeeded();
    await expect.poll(() => first.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    // Every bundled picture on the page (hero, promos, products) has loaded once scrolled to.
    const pictures = page.locator('img[src^="/media/"]');
    for (let i = 0; i < (await pictures.count()); i++) {
      const img = pictures.nth(i);
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { message: await img.getAttribute('src') ?? '' }).toBe(true);
    }
    expect(await noHorizontalOverflow(page), `sideways scroll at ${width}px`).toBe(true);
  }

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(page.getByRole('heading', { name: row.heroTitle, level: 1 })).toBeVisible();
    await expect(page.getByText(/^Loading (store|products)\.\.\.$/)).toHaveCount(0);
    // Tailwind's dark variant follows the `dark` class (darkMode: 'class'), so set it as a11y.spec.ts does.
    await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
    const violations = await unexpectedViolations(page, 'storefront', STOREFRONT_EXCEPTIONS);
    expect(formatViolations(violations), `axe (${scheme})`).toEqual([]);
  }

  expect(failedMedia).toEqual([]);
}

for (const row of TEMPLATES) {
  test(`${row.name}: applies on an empty store, publishes, and its public Home shows the hero and pictures, fits 375 and 1280 px and passes axe`, async ({ owner }) => {
    await expectTemplateApplies(owner.page, owner.api, row.id);
  });
}

test('Retail: ticking Add sample products adds 8 products named "Sample: …" and the public product row shows them', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await applyAndPublish(page, api, 'Retail');
  await expect.poll(() => productNames(page, publicKey)).toEqual([...RETAIL_SAMPLES].sort());
  await page.goto(`/store/${publicKey}`);
  const row = page.getByRole('region', { name: 'Our picks' });
  for (const name of RETAIL_SAMPLES) await expect(row.getByText(name, { exact: true })).toBeVisible();
});

test('Retail: unticking Add sample products adds none', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const section = await chooseTemplate(page, 'Retail');
  const box = section.getByRole('checkbox', { name: 'Add sample products' });
  await box.uncheck();
  await section.getByRole('button', { name: 'Apply' }).click();
  await expect(section).toBeHidden();
  await expect(page.getByText('Template applied')).toBeVisible();
  await expect.poll(async () => (await api.readDraft()).components.length).toBeGreaterThan(0);
  // The products list stays empty, and the owner sees no "Added" message.
  await expect(page.getByText(/^Added \d+ sample products$/)).toHaveCount(0);
  expect(await productCount(page, publicKey)).toBe(0);
  await page.reload();
  await page.getByRole('heading', { name: /^Editing:/ }).waitFor();
  expect(await productCount(page, publicKey)).toBe(0);
});
