import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { canvasCell, clickEdit, hideSettingsPanel, hero, isDesktop, openBuilder, ordered, textBlock } from './helpers/blocks';
import { pagesPanel, storePage } from './helpers/builder';
import { formatViolations, staleExceptions, unexpectedViolations } from './helpers/axe';
import type { A11yException, ScanPage } from './helpers/axe';
import { computedStyle, contrastRatio } from './helpers/layout';
import { reviewShot } from './helpers/review-shots';
import { KNOWN_EXCEPTIONS } from './helpers/a11yExceptions';
import type { StoreApi } from './helpers/store';
import type { StoreComponent, StoreTheme } from '../../src/types/store';
// The app's own list (pure data; its only import is a type), so every preset the app offers is scanned.
import { THEME_PRESETS } from '../../src/lib/themePresets';

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const IMAGE_URL = 'https://images.test/photo.png';

for (const scheme of ['light', 'dark'] as const) {
  for (const type of ['IMAGE', 'HERO'] as const) {
    test(`open ${type} starter image picker is accessible in ${scheme}`, async ({ owner }) => {
      const { page, api } = owner;
      const block: StoreComponent = type === 'IMAGE'
        ? { id: 'picker-image', position: 0, type: 'IMAGE', props: { imageUrl: '', alt: 'Authored description', caption: '', aspect: 'auto' } }
        : hero('picker-hero', 'Picker hero');
      await api.saveDraft({ components: [block] });
      await page.emulateMedia({ colorScheme: scheme });
      await openBuilder(page, 1);
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value === 'dark'), scheme);
      await clickEdit(page, page.getByRole('button', { name: `Edit ${type.toLowerCase()} block`, exact: true }));
      await page.getByRole('button', { name: 'Choose starter image' }).click();
      const picker = page.getByRole('region', { name: 'Starter images' });
      await expect(picker).toBeVisible();
      await expectNoViolations(page, 'builder');
      await picker.getByRole('button', { name: 'Clothing', exact: true }).click();
      await picker.getByRole('radio', { name: 'Clothing — product 1 — shirt' }).check();
      await expectNoViolations(page, 'builder');
    });
  }
}

/** Answers every request to the test image host with a 1x1 PNG; register before navigating. */
async function serveImages(page: Page): Promise<void> {
  await page.route('https://images.test/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
}


// The Marketplace template's Home hero (src/lib/templates.ts).
const MARKETPLACE_HERO = 'Everything you need, delivered';

const HERO_TITLE = 'Accessible hero';
const PRODUCT_NAME = 'Ceramic mug';

/** A draft with every block type and mixed widths: full hero, two halves, a third plus two-thirds. */
const mixedLayout = (): StoreComponent[] =>
  ordered([
    {
      id: 'h',
      position: 0,
      type: 'HERO',
      props: { title: HERO_TITLE, subtitle: 'A short subtitle', buttonLabel: 'Shop now', buttonLink: { kind: 'url', href: 'https://example.com' }, align: 'center' },
    },
    textBlock('t1', 'Left half', { span: 6 }),
    textBlock('t2', 'Right half', { span: 6, background: '#1e3a8a' }),
    { id: 'g', position: 0, type: 'PRODUCT_GRID', props: { heading: 'Featured products', showSearch: true, columns: 3 }, layout: { span: 8, minHeight: 'auto', padding: 'default', background: null, corners: 'default' } },
    { id: 'c', position: 0, type: 'CONTACT_FORM', props: { heading: 'Get in touch', intro: 'We reply within a day.' }, layout: { span: 4, minHeight: 'auto', padding: 'default', background: null, corners: 'default' } },
  ]);

async function expectNoViolations(page: Page, kind: ScanPage): Promise<void> {
  const violations = await unexpectedViolations(page, kind, KNOWN_EXCEPTIONS);
  // Compared as formatted lines so a failure names the rule and the elements, not a JSON dump.
  expect(formatViolations(violations)).toEqual([]);
}

/**
 * Waits until the storefront has rendered its blocks and the product list. The loading skeletons are
 * matched by their screen-reader text, not by role=status, because the preview's feedback banners
 * also use role=status.
 */
async function waitForStorefront(page: Page, heroTitle: string, productName?: string): Promise<void> {
  await expect(page.getByRole('heading', { name: heroTitle })).toBeVisible();
  if (productName) await expect(page.getByText(productName, { exact: true })).toBeVisible();
  await expect(page.getByText(/^Loading (store|products)\.\.\.$/)).toHaveCount(0);
}

async function seedMixedStore(api: StoreApi, theme?: StoreTheme): Promise<void> {
  await api.addProduct({ name: PRODUCT_NAME, description: 'Holds a full cup of coffee.', priceAmount: 12.5, inventory: 8 });
  await api.saveDraft({ components: mixedLayout(), ...(theme ? { theme } : {}) });
}

/** The box that paints a block's background: the parent of its heading. */
const boxOf = (scope: Page | Locator, title: string, level: 1 | 2): Locator =>
  scope.getByRole('heading', { name: title, level }).locator('..');

/** `#rrggbb` as the browser's computed `rgb(r, g, b)`. */
function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** The page shows this theme: the hero paints its primary colour, a plain text block its background and text colour. */
async function expectThemeApplied(page: Page, theme: StoreTheme): Promise<void> {
  await expect.poll(() => computedStyle(boxOf(page, HERO_TITLE, 1), 'background-color')).toBe(hexToRgb(theme.primaryColor));
  const plain = boxOf(page, 'Left half', 2);
  await expect.poll(() => computedStyle(plain, 'background-color')).toBe(hexToRgb(theme.backgroundColor));
  await expect.poll(() => computedStyle(plain, 'color')).toBe(hexToRgb(theme.textColor));
}

async function expectReadable(text: Locator, box: Locator): Promise<number> {
  const ratio = contrastRatio(await computedStyle(text, 'color'), await computedStyle(box, 'background-color'));
  expect(ratio, `contrast of ${text.toString()}`).toBeGreaterThanOrEqual(4.5);
  return ratio;
}

test('the app offers the theme presets the scans expect', () => {
  // Guards the import: an empty or renamed list would silently scan nothing.
  expect(THEME_PRESETS.map((p) => p.name)).toEqual(['Classic', 'Sunset', 'Forest', 'Midnight']);
});

test.describe('axe scan (WCAG 2.1 A and AA)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the builder with an empty store (the template picker), in ${scheme} mode`, async ({ owner }) => {
      const { page } = owner;
      await page.emulateMedia({ colorScheme: scheme });
      await openBuilder(page, 0);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      const section = page.getByRole('region', { name: 'Choose a starting point' });
      await expect(section).toBeVisible();
      await expect(section.getByRole('img')).toHaveCount(0);
      await expect(section.locator('img[alt=""]').first()).toBeVisible();
      await expectNoViolations(page, 'builder');
      // A chip narrows the cards; the pressed chip and the one card left are scanned too.
      await section.getByRole('button', { name: 'Beauty' }).click();
      await expect(section.getByRole('status')).toHaveText('1 template');
      await expect(section.getByRole('radio', { name: /^Cosmetics/ })).toBeChecked();
      await expectNoViolations(page, 'builder');
    });
  }

  test('the builder with a Newsletter block on the canvas', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({
      components: ordered([
        hero('h', HERO_TITLE),
        {
          id: 'n1',
          position: 0,
          type: 'NEWSLETTER' as const,
          props: { heading: 'Stay in the loop', intro: 'Get news about new products and offers.', buttonLabel: 'Subscribe', successMessage: 'Thanks for subscribing!' },
        },
      ]),
    });
    await openBuilder(page, 2);
    await expect(canvasCell(page, 'Stay in the loop').getByLabel('Email address')).toBeDisabled();
    await expectNoViolations(page, 'builder');
  });

  test('the builder with a mixed-layout draft', async ({ owner }) => {
    const { page, api } = owner;
    await seedMixedStore(api);
    await openBuilder(page, 5);
    await expect(canvasCell(page, PRODUCT_NAME)).toBeVisible();
    await reviewShot(page, 'builder-mixed-layout');
    await expectNoViolations(page, 'builder');
  });

  test("the builder with a block's settings open", async ({ owner }) => {
    const { page, api } = owner;
    await seedMixedStore(api);
    await openBuilder(page, 5);
    const edit = page.getByRole('button', { name: 'Edit hero block' });
    await clickEdit(page, edit);
    await expect(edit).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('Title', { exact: true })).toBeVisible();
    await expectNoViolations(page, 'builder');
    await page.getByRole('tab', { name: 'Layout' }).click();
    await expect(page.getByLabel('Background colour', { exact: true })).toBeVisible();
    await expectNoViolations(page, 'builder');
  });

  test('the builder with the footer settings (nested lists) open', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({ pages: [storePage('about-id', 'About us', 'about-us')] });
    await openBuilder(page, 0);
    await page.getByRole('button', { name: 'Add Footer' }).click();
    // The pointer rests on the button just clicked; its hover colour is not what is being scanned.
    await page.mouse.move(0, 0);
    const edit = page.getByRole('button', { name: 'Edit footer block' });
    if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
    await expect(page.getByRole('group', { name: 'column 1', exact: true })).toBeVisible();
    await expectNoViolations(page, 'builder');
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the builder with the template picker dialog open, in ${scheme} mode`, async ({ owner }) => {
      const { page, api } = owner;
      await seedMixedStore(api);
      await page.emulateMedia({ colorScheme: scheme });
      await openBuilder(page, 5);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await page.getByRole('button', { name: 'Start from template' }).click();
      const dialog = page.getByRole('alertdialog', { name: 'Replace your current store?' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('radio', { name: /^Marketplace/ })).toBeChecked();
      await expectNoViolations(page, 'builder');
    });
  }

  test('the builder with the delete-page confirmation open', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({ components: ordered([hero('h', HERO_TITLE)]), pages: [storePage('p1', 'About', 'about', ordered([textBlock('a', 'About us')]))] });
    await openBuilder(page, 1);
    await pagesPanel(page).getByRole('button', { name: 'About', exact: true }).click();
    await pagesPanel(page).getByRole('button', { name: 'Delete page' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Delete "About"?' })).toBeVisible();
    await expectNoViolations(page, 'builder');
  });

  for (const { name, theme } of THEME_PRESETS) {
    test(`the published storefront with the ${name} theme`, async ({ owner }) => {
      const { page, api, publicKey } = owner;
      await seedMixedStore(api, theme);
      await api.publish();
      await page.goto(`/store/${publicKey}`);
      await waitForStorefront(page, HERO_TITLE, PRODUCT_NAME);
      await expectThemeApplied(page, theme);
      await expectNoViolations(page, 'storefront');
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`a store with a feature strip, an FAQ and testimonials, in ${scheme} mode`, async ({ owner }) => {
      const { page, api, publicKey } = owner;
      const items = (n: number) => Array.from({ length: n }, (_, i) => i);
      await api.saveDraft({
        components: ordered([
          hero('h', HERO_TITLE),
          {
            id: 'fs',
            position: 0,
            type: 'FEATURE_STRIP',
            props: { items: items(3).map((i) => ({ id: `f${i}`, icon: (['truck', 'gift', 'headset'] as const)[i], title: `Feature ${i + 1}`, text: 'A short line about it.' })) },
          },
          { id: 'fq', position: 0, type: 'FAQ', props: { heading: 'Questions', items: items(2).map((i) => ({ id: `q${i}`, question: `Question ${i + 1}?`, answer: 'An answer.\nOn two lines.' })) } },
          {
            id: 'ts',
            position: 0,
            type: 'TESTIMONIALS',
            props: { heading: 'Kind words', items: items(2).map((i) => ({ id: `t${i}`, quote: 'Lovely.', name: `Customer ${i + 1}`, place: 'Oslo' })) },
          },
        ]),
      });
      await api.publish();
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByRole('heading', { name: 'Kind words' })).toBeVisible();
      // Open one answer so the open state is scanned too.
      await page.locator('details summary').first().click();
      await expect(page.getByText('On two lines.').first()).toBeVisible();
      await expectNoViolations(page, 'storefront');
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`a store with a product row, in ${scheme} mode`, async ({ owner }) => {
      const { page, api, publicKey } = owner;
      for (let i = 1; i <= 10; i++) await api.addProduct({ name: `Row product ${i}`, priceAmount: i, description: 'A fine thing for the shelf.' });
      await api.saveDraft({
        components: ordered([
          hero('h', HERO_TITLE),
          { id: 'pr', position: 0, type: 'PRODUCT_ROW', props: { heading: 'Featured products', source: 'all', productIds: [], limit: 12, showSeeAll: true, seeAllLabel: 'See all' } },
        ]),
      });
      await api.publish();
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByRole('region', { name: 'Featured products' })).toBeVisible();
      // The arrows show from the sm width; below it touch scrolls the row.
      if ((page.viewportSize()?.width ?? 0) >= 640) await expect(page.getByRole('button', { name: 'Scroll right' })).toBeVisible();
      await expectNoViolations(page, 'storefront');
    });
  }

  test('axe: the promo rail and the product row have no violations in light and dark', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await page.route('https://images.test/**', (route) =>
      route.request().url().endsWith('/broken.png') ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }),
    );
    for (let i = 1; i <= 8; i++) await api.addProduct({ name: `Both product ${i}`, priceAmount: i, description: 'A fine thing for the shelf.' });
    await api.saveDraft({
      pages: [storePage('about-id', 'About us', 'about-us')],
      components: ordered([
        hero('h', HERO_TITLE),
        {
          id: 'pr',
          position: 0,
          type: 'PROMO_RAIL',
          props: {
            heading: 'Weekend deals',
            cards: [
              { id: 'k1', heading: 'Linked card', subline: 'With a picture', imageUrl: IMAGE_URL, finePrint: 'Terms apply', background: '#fef3c7', link: { kind: 'page', pageId: 'about-id' } },
              { id: 'k2', heading: 'Dark card', subline: 'Light text', imageUrl: 'https://images.test/broken.png', finePrint: '', background: '#000000', link: null },
              { id: 'k3', heading: 'Plain card', subline: 'Default colour', imageUrl: '', finePrint: '', background: null, link: { kind: 'url', href: 'https://example.com' } },
              { id: 'k4', heading: 'Mid card', subline: 'A mid-tone', imageUrl: '', finePrint: 'Small print', background: '#7b7b7b', link: null },
              { id: 'k5', heading: 'Blue card', subline: 'Deep blue', imageUrl: '', finePrint: '', background: '#1d4ed8', link: null },
              { id: 'k6', heading: 'Sixth card', subline: '', imageUrl: '', finePrint: '', background: '#dcfce7', link: null },
            ],
          },
        },
        { id: 'pw', position: 0, type: 'PRODUCT_ROW', props: { heading: 'Featured products', source: 'all', productIds: [], limit: 12, showSeeAll: true, seeAllLabel: 'See all' } },
      ]),
    });
    await api.publish();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByRole('region', { name: 'Weekend deals' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Featured products' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Dark card' })).toBeVisible();
      await expectNoViolations(page, 'storefront');
    }
  });

  test('axe: gallery and footer have no violations in light and dark', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await page.route('https://images.test/**', (route) =>
      route.request().url().endsWith('/broken.png') ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }),
    );
    await api.saveDraft({
      pages: [storePage('about-id', 'About us', 'about-us')],
      components: ordered([
        hero('h', HERO_TITLE),
        {
          id: 'g',
          position: 0,
          type: 'GALLERY',
          props: {
            heading: 'Lookbook',
            columns: 3,
            images: [
              { id: 'g1', imageUrl: IMAGE_URL, alt: 'A photo of the shop' },
              { id: 'g2', imageUrl: 'https://images.test/broken.png', alt: 'A photo that is missing' },
            ],
          },
        },
        {
          id: 'f',
          position: 0,
          type: 'FOOTER',
          props: {
            copyright: 'All rights reserved',
            backToTop: true,
            columns: [
              { id: 'c1', heading: 'Shop', links: [{ id: 'l1', label: 'About us', target: { kind: 'page', pageId: 'about-id' } }] },
              { id: 'c2', heading: 'Help', links: [{ id: 'l2', label: 'Elsewhere', target: { kind: 'url', href: 'https://example.com' } }] },
            ],
          },
        },
      ]),
    });
    await api.publish();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByRole('heading', { name: 'Lookbook' })).toBeVisible();
      await expect(page.getByText('A photo that is missing')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Back to top' })).toBeVisible();
      await expectNoViolations(page, 'storefront');
    }
  });

  test('axe: the newsletter block has no violations in light and dark, with its messages and in the preview', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    // Sign-ups are answered here, so the scan stores nothing (the sign-up itself is covered in newsletter.spec.ts).
    await page.route('**/api/store/newsletter', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: '{"success":true}' }));
    const props = { heading: 'Stay in the loop', intro: 'Get news about new products and offers.', buttonLabel: 'Subscribe', successMessage: 'Thanks for subscribing!' };
    await api.saveDraft({
      components: ordered([
        hero('h', HERO_TITLE),
        { id: 'n1', position: 0, type: 'NEWSLETTER' as const, props },
        {
          id: 'n2',
          position: 0,
          type: 'NEWSLETTER' as const,
          props: { ...props, heading: 'Dark sign-up' },
          layout: { span: 12, minHeight: 'auto', padding: 'default', background: '#1e293b', corners: 'default' },
        },
      ]),
    });
    await api.publish();
    const first = page.locator('form').filter({ has: page.getByLabel('Email address') }).first();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByRole('heading', { name: 'Dark sign-up' })).toBeVisible();
      await expectNoViolations(page, 'storefront');
      // The error, then the success message.
      await first.getByLabel('Email address').fill('not-an-email');
      await first.getByRole('button', { name: 'Subscribe' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'Enter a valid email address.' })).toBeVisible();
      await expectNoViolations(page, 'storefront');
      await first.getByLabel('Email address').fill('ada@example.com');
      await first.getByRole('button', { name: 'Subscribe' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Thanks for subscribing!' })).toBeFocused();
      await expectNoViolations(page, 'storefront');
      // The preview shows the form turned off, with its note.
      await page.goto(`/store/${publicKey}/preview`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByText('Sign-ups are turned off in the preview.')).toHaveCount(2);
      await expectNoViolations(page, 'preview');
    }
  });

  test('axe: a solid button, an outline button and a divider have no violations in light and dark', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    const link = { kind: 'url' as const, href: 'https://example.com' };
    await api.saveDraft({
      components: ordered([
        hero('h', HERO_TITLE),
        { id: 'b1', position: 0, type: 'BUTTON' as const, props: { label: 'Solid button', link, style: 'solid' as const, size: 'md' as const, align: 'center' as const } },
        { id: 'b2', position: 0, type: 'BUTTON' as const, props: { label: 'Outline button', link, style: 'outline' as const, size: 'md' as const, align: 'center' as const } },
        { id: 'd1', position: 0, type: 'DIVIDER' as const, props: { kind: 'line' as const, height: 'md' as const } },
        { id: 'd2', position: 0, type: 'DIVIDER' as const, props: { kind: 'space' as const, height: 'md' as const } },
      ]),
    });
    await api.publish();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.getByRole('link', { name: 'Solid button' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Outline button' })).toBeVisible();
      await expectNoViolations(page, 'storefront');
    }
  });

  test('axe: each tone has no violations in light and dark', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await api.saveDraft({
      components: ordered([
        hero('h', HERO_TITLE),
        ...(['info', 'promo', 'alert'] as const).map((tone) => ({
          id: `n-${tone}`,
          position: 0,
          type: 'NOTICE_BANNER' as const,
          props: { text: `A ${tone} notice`, link: { kind: 'url' as const, href: 'https://example.com' }, linkLabel: `More ${tone}`, tone, dismissible: true },
        })),
      ]),
    });
    await api.publish();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/store/${publicKey}`);
      await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
      await waitForStorefront(page, HERO_TITLE);
      await expect(page.locator('[data-notice][data-dismissal-checked="true"]')).toHaveCount(3);
      await expect(page.getByRole('region')).toHaveCount(0);
      await expectNoViolations(page, 'storefront');
    }
  });

  test('the draft preview', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await seedMixedStore(api);
    await page.goto(`/store/${publicKey}/preview`);
    await waitForStorefront(page, HERO_TITLE, PRODUCT_NAME);
    await expectNoViolations(page, 'preview');
  });

  test('the Marketplace storefront', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await openBuilder(page, 0);
    await hideSettingsPanel(page);
    await page.getByRole('region', { name: 'Choose a starting point' }).getByRole('button', { name: 'Apply' }).click();
    await expect.poll(async () => (await api.readDraft()).components.length).toBe(7);
    await api.publish();
    await page.goto(`/store/${publicKey}`);
    await waitForStorefront(page, MARKETPLACE_HERO);
    await reviewShot(page, 'marketplace-storefront');
    await expectNoViolations(page, 'storefront');
  });

  test('the Marketplace storefront header', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await openBuilder(page, 0);
    await hideSettingsPanel(page);
    await page.getByRole('region', { name: 'Choose a starting point' }).getByRole('button', { name: 'Apply' }).click();
    await expect.poll(async () => (await api.readDraft()).navigation?.style).toBe('header');
    await api.publish();
    await page.goto(`/store/${publicKey}`);
    await waitForStorefront(page, MARKETPLACE_HERO);
    await expect(page.getByRole('search').getByRole('searchbox', { name: 'Search products' })).toBeVisible();
    await reviewShot(page, 'marketplace-header');
    await expectNoViolations(page, 'storefront');
  });

  test('a product results page', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await api.addProduct({ name: 'Ceramic mug', priceAmount: 20 });
    await api.addProduct({ name: 'Mug warmer', priceAmount: 12 });
    await api.addProduct({ name: 'Steel bottle', priceAmount: 5 });
    await api.saveDraft({ components: ordered([hero('h', HERO_TITLE)]), navigation: { style: 'header', brand: 'Test brand', links: [] } });
    await api.publish();
    await page.goto(`/store/${publicKey}/products?q=mug`);
    await expect(page.getByText('Ceramic mug', { exact: true })).toBeVisible();
    await expect(page.getByText('Steel bottle')).toHaveCount(0);
    await expect(page.getByText(/^Loading (store|products)\.\.\.$/)).toHaveCount(0);
    await reviewShot(page, 'product-results');
    await expectNoViolations(page, 'storefront');
  });

  test('a hero with a background image', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await serveImages(page);
    const base = hero('h', HERO_TITLE);
    if (base.type !== 'HERO') throw new Error('expected a hero block');
    await api.saveDraft({ components: ordered([{ ...base, props: { ...base.props, imageUrl: IMAGE_URL } }, textBlock('t', 'Below the hero')]) });
    await api.publish();
    await page.goto(`/store/${publicKey}`);
    await waitForStorefront(page, HERO_TITLE);
    await reviewShot(page, 'hero-image');
    await expectNoViolations(page, 'storefront');
  });
});

test.describe('stale exceptions', () => {
  // Each exception is scanned with only its rule and no filtering on a page known to show it; if it
  // no longer fails there, the test names the entry to remove. The elements are the same at both
  // widths, so one project is enough.
  test.beforeEach(({}, info) => {
    test.skip(!isDesktop(info), 'exceptions do not depend on the viewport; checked once, on desktop');
  });

  const byId = (...ids: string[]): A11yException[] => ids.map((id) => {
    const e = KNOWN_EXCEPTIONS.find((x) => x.id === id);
    if (!e) throw new Error(`no exception ${id}`);
    return e;
  });

  // The ids the probe tests below check; every exception must be in one of them.
  const PROBED = ['A11Y-001', 'A11Y-004', 'A11Y-010', 'A11Y-007', 'A11Y-008', 'A11Y-009'];

  test('every exception id is unique and probed below', () => {
    const ids = KNOWN_EXCEPTIONS.map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect([...PROBED].sort()).toEqual([...ids].sort());
  });

  test('the empty builder and an empty product grid still show A11Y-001, 004 and 010', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await openBuilder(page, 0);
    await expect(page.getByText('Drag a block here, or use the buttons above.')).toBeVisible();
    expect(await staleExceptions(page, byId('A11Y-001', 'A11Y-010'))).toEqual([]);
    await api.saveDraft({ components: mixedLayout() });
    await page.goto(`/store/${publicKey}/preview`);
    await waitForStorefront(page, HERO_TITLE);
    await expect(page.getByText('No products available yet.')).toBeVisible();
    expect(await staleExceptions(page, byId('A11Y-004'))).toEqual([]);
  });

  test('a builder with a product and block settings open still shows A11Y-007, 008 and 009', async ({ owner }) => {
    const { page, api } = owner;
    await seedMixedStore(api);
    await openBuilder(page, 5);
    await expect(canvasCell(page, PRODUCT_NAME)).toBeVisible();
    // The floating settings pane scrolls independently; bring the product manager into view
    // before checking its known element-level exceptions.
    await page.getByRole('heading', { name: 'Manage Products' }).scrollIntoViewIfNeeded();
    // At xl Manage Products shows in the right pane only while no block is selected, so its
    // exceptions are probed before the settings open, and the settings' one after.
    expect(await staleExceptions(page, byId('A11Y-007', 'A11Y-008'))).toEqual([]);
    await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
    await expect(page.getByRole('tab', { name: 'Layout' })).toBeVisible();
    expect(await staleExceptions(page, byId('A11Y-009'))).toEqual([]);
  });
});

test.describe('contrast', () => {
  for (const { name, theme } of THEME_PRESETS) {
    test(`the ${name} hero text is readable on its background`, async ({ owner }) => {
      const { page, api, publicKey } = owner;
      await api.saveDraft({ components: mixedLayout(), theme });
      await api.publish();
      await page.goto(`/store/${publicKey}`);
      const box = boxOf(page, HERO_TITLE, 1);
      await expect(box).toBeVisible();
      // The hero paints the theme's primary colour unless the block sets its own background.
      await expectThemeApplied(page, theme);
      await expectReadable(box.getByRole('heading', { name: HERO_TITLE }), box);
      await expectReadable(box.getByText('A short subtitle'), box);
      const button = box.getByRole('link', { name: 'Shop now' });
      await expectReadable(button, button);
      await reviewShot(page, `hero-${name}`);
    });
  }

  test('a block with a custom background keeps its text readable', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await api.saveDraft({ components: mixedLayout() });
    await api.publish();
    await page.goto(`/store/${publicKey}`);
    const box = boxOf(page, 'Right half', 2);
    await expect(box).toBeVisible();
    await expect.poll(() => computedStyle(box, 'background-color')).toBe('rgb(30, 58, 138)');
    await expectReadable(box.getByRole('heading', { name: 'Right half' }), box);
    await expectReadable(box.getByText('Body text'), box);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`landing page in ${scheme} mode`, async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (scheme === 'dark') await page.getByRole('button', { name: 'Toggle dark mode' }).click();
    // Only the existing document-wide viewport exception applies to the landing page.
    const violations = await unexpectedViolations(page, 'builder', KNOWN_EXCEPTIONS.filter((e) => e.scope === 'document'));
    expect(formatViolations(violations)).toEqual([]);
  });
}

test('open wallet menu is accessible', async ({ owner }) => {
  await owner.page.goto('/');
  await owner.page.getByRole('banner').getByRole('button', { name: /…/ }).click();
  await expect(owner.page.getByRole('menu', { name: 'Wallet' })).toBeVisible();
  await expectNoViolations(owner.page, 'builder');
});
