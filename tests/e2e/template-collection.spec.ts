import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder } from './helpers/blocks';
import { formatViolations, unexpectedViolations } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import type { StoreApi } from './helpers/store';

/**
 * Every store-type template, by what a shopper sees first. The hero titles are stated here rather than
 * imported from src/lib/templates.ts, so a changed title is a visible change to this spec too.
 * Later templates append a row.
 */
const TEMPLATES: readonly { id: string; name: string; heroTitle: string }[] = [
  { id: 'marketplace', name: 'Marketplace', heroTitle: 'Everything you need, delivered' },
];

// The exceptions that apply to every storefront scan (tests/e2e/a11y.spec.ts keeps the full list and
// its stale check); nothing is added here.
const STOREFRONT_EXCEPTIONS = [
  {
    id: 'A11Y-001',
    rule: 'meta-viewport',
    scope: 'document' as const,
    pages: ['storefront' as const],
    reason: 'src/app/layout.tsx sets `maximumScale: 1`, so pinch-zoom is blocked (WCAG 1.4.4).',
    fix: 'Remove maximumScale from the viewport export.',
  },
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

const productCount = async (page: Page, publicKey: string): Promise<number> => {
  const res = await page.request.get(`/api/store/products?publicKey=${publicKey}`);
  return ((await res.json()) as { products: unknown[] }).products.length;
};

/** Applies the template on an empty store through the picker, with its sample products, and publishes. */
async function applyAndPublish(page: Page, api: StoreApi, name: string): Promise<void> {
  await openBuilder(page, 0);
  const section = page.getByRole('region', { name: 'Choose a starting point' });
  await section.getByRole('radio', { name: new RegExp(`^${name}`) }).check();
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
