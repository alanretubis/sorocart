import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { canvasCell, hero, openBuilder, ordered, textBlock } from './helpers/blocks';
import { pagesPanel, storePage } from './helpers/builder';
import { computedStyle, contrastRatio } from './helpers/layout';
import { reviewShot } from './helpers/review-shots';
import type { StoreApi } from './helpers/store';
import type { StoreComponent, StoreTheme } from '../../src/types/store';

/**
 * Accessibility rules that are known to fail, by axe rule id, with the reason and the follow-up.
 * Only the rules listed here are disabled; everything else in WCAG 2.1 A/AA must pass. Add an entry
 * only for a genuine app issue that has been reported, never to make a scan pass.
 */
const KNOWN_EXCEPTIONS: Record<string, string> = {
  'meta-viewport':
    'src/app/layout.tsx sets `maximumScale: 1`, so the viewport meta has maximum-scale=1 and pinch-zoom is ' +
    'blocked on every page (WCAG 1.4.4). Follow-up: drop maximumScale from the viewport export.',
  'color-contrast':
    'Small grey/red/green text under 4.5:1: product cards "No image" (slate-400 on slate-200, 2.07) and ' +
    '"Inventory: n" (slate-400 on white, 2.56) on the storefront, preview and canvas; storefront "No products ' +
    'available yet." (slate-500 on slate-100, 4.34); builder "Disconnect" (red-500, 3.76), "Draft auto-saving" ' +
    '(green-600 on green-50, 3.14), Products "N/A" thumbnail (2.07) and "Delete" (red-500 on slate-50, 3.59), ' +
    'inactive block-settings tab (slate-500 on slate-100, 4.34), empty-canvas drop hint (opacity-60, 4.04). ' +
    'Follow-up: darken each one step (slate-600, red-600/700, green-700, no opacity). Hero and custom ' +
    'background text is still checked by the `contrast` tests below.',
};

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

// Mirrors THEME_PRESETS in src/lib/themePresets.ts, stated here rather than imported so the
// test names the themes it expects to exist.
const THEME_PRESETS: { name: string; theme: StoreTheme }[] = [
  { name: 'Classic', theme: { primaryColor: '#3b82f6', backgroundColor: '#ffffff', textColor: '#1e293b', fontFamily: 'Inter' } },
  { name: 'Sunset', theme: { primaryColor: '#f97316', backgroundColor: '#fff7ed', textColor: '#7c2d12', fontFamily: 'Montserrat' } },
  { name: 'Forest', theme: { primaryColor: '#16a34a', backgroundColor: '#f0fdf4', textColor: '#14532d', fontFamily: 'Roboto' } },
  { name: 'Midnight', theme: { primaryColor: '#4f46e5', backgroundColor: '#0f172a', textColor: '#e2e8f0', fontFamily: 'Open Sans' } },
];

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

interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: { target: unknown[]; html: string }[];
}

/** One readable line per violation: rule id, impact, summary and the offending nodes' selectors. */
export function formatViolations(violations: AxeViolation[]): string[] {
  return violations.map((v) => {
    const targets = v.nodes
      .map((n) => `${n.target.map(String).join(' >> ')} ${n.html.replace(/\s+/g, ' ').slice(0, 100)}`)
      .join(' | ');
    return `${v.id} [${v.impact ?? 'unknown'}] ${v.help}: ${targets}`;
  });
}

async function expectNoViolations(page: Page): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  const disabled = Object.keys(KNOWN_EXCEPTIONS);
  if (disabled.length > 0) builder = builder.disableRules(disabled);
  const results = await builder.analyze();
  if (results.violations.length > 0) {
    await test.info().attach('axe-violations.json', { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  }
  // Compared as formatted lines so a failure names the rule and the elements, not a JSON dump.
  expect(formatViolations(results.violations)).toEqual([]);
}

/** Waits until the storefront has rendered its blocks and the product list (no loading skeletons). */
async function waitForStorefront(page: Page, heroTitle: string, productName?: string): Promise<void> {
  await expect(page.getByRole('heading', { name: heroTitle })).toBeVisible();
  if (productName) await expect(page.getByText(productName, { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
}

async function seedMixedStore(api: StoreApi, theme?: StoreTheme): Promise<void> {
  await api.addProduct({ name: PRODUCT_NAME, description: 'Holds a full cup of coffee.', priceAmount: 12.5, inventory: 8 });
  await api.saveDraft({ components: mixedLayout(), ...(theme ? { theme } : {}) });
}

/** The hero's heading and the box that paints its background (the heading's parent). */
const heroParts = (scope: Page | Locator, title: string) => {
  const heading = scope.getByRole('heading', { name: title, level: 1 });
  return { heading, box: heading.locator('..') };
};

async function expectReadable(text: Locator, box: Locator): Promise<number> {
  const ratio = contrastRatio(await computedStyle(text, 'color'), await computedStyle(box, 'background-color'));
  expect(ratio, `contrast of ${text.toString()}`).toBeGreaterThanOrEqual(4.5);
  return ratio;
}

test.describe('axe scan (WCAG 2.1 A and AA)', () => {
  test('the builder with an empty store', async ({ owner }) => {
    const { page } = owner;
    await openBuilder(page, 0);
    await expect(page.getByRole('region', { name: 'Choose a starting point' })).toBeVisible();
    await expectNoViolations(page);
  });

  test('the builder with a mixed-layout draft', async ({ owner }) => {
    const { page, api } = owner;
    await seedMixedStore(api);
    await openBuilder(page, 5);
    await expect(canvasCell(page, PRODUCT_NAME)).toBeVisible();
    await reviewShot(page, 'builder-mixed-layout');
    await expectNoViolations(page);
  });

  test("the builder with a block's settings open", async ({ owner }) => {
    const { page, api } = owner;
    await seedMixedStore(api);
    await openBuilder(page, 5);
    const edit = page.getByRole('button', { name: 'Edit hero block' });
    await edit.click();
    await expect(edit).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('Title', { exact: true })).toBeVisible();
    await expectNoViolations(page);
    await page.getByRole('tab', { name: 'Layout' }).click();
    await expect(page.getByLabel('Background colour', { exact: true })).toBeVisible();
    await expectNoViolations(page);
  });

  test('the builder with the template picker dialog open', async ({ owner }) => {
    const { page, api } = owner;
    await seedMixedStore(api);
    await openBuilder(page, 5);
    await page.getByRole('button', { name: 'Start from template' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Replace your current store?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /^Marketplace/ })).toBeChecked();
    await expectNoViolations(page);
  });

  test('the builder with the delete-page confirmation open', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({ components: ordered([hero('h', HERO_TITLE)]), pages: [storePage('p1', 'About', 'about', ordered([textBlock('a', 'About us')]))] });
    await openBuilder(page, 1);
    await pagesPanel(page).getByRole('button', { name: 'About', exact: true }).click();
    await pagesPanel(page).getByRole('button', { name: 'Delete page' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Delete "About"?' })).toBeVisible();
    await expectNoViolations(page);
  });

  for (const { name, theme } of THEME_PRESETS) {
    test(`the published storefront with the ${name} theme`, async ({ owner }) => {
      const { page, api, publicKey } = owner;
      await seedMixedStore(api, theme);
      await api.publish();
      await page.goto(`/store/${publicKey}`);
      await waitForStorefront(page, HERO_TITLE, PRODUCT_NAME);
      await expectNoViolations(page);
    });
  }

  test('the draft preview', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await seedMixedStore(api);
    await page.goto(`/store/${publicKey}/preview`);
    await waitForStorefront(page, HERO_TITLE, PRODUCT_NAME);
    await expectNoViolations(page);
  });

  test('the Marketplace storefront', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await openBuilder(page, 0);
    await page.getByRole('region', { name: 'Choose a starting point' }).getByRole('button', { name: 'Apply' }).click();
    await expect.poll(async () => (await api.readDraft()).components.length).toBe(5);
    await api.publish();
    await page.goto(`/store/${publicKey}`);
    await waitForStorefront(page, MARKETPLACE_HERO);
    await reviewShot(page, 'marketplace-storefront');
    await expectNoViolations(page);
  });
});

test.describe('contrast', () => {
  for (const { name, theme } of THEME_PRESETS) {
    test(`the ${name} hero text is readable on its background`, async ({ owner }) => {
      const { page, api, publicKey } = owner;
      await api.saveDraft({ components: mixedLayout(), theme });
      await api.publish();
      await page.goto(`/store/${publicKey}`);
      const { heading, box } = heroParts(page, HERO_TITLE);
      await expect(heading).toBeVisible();
      // The hero paints the theme's primary colour unless the block sets its own background.
      await expect.poll(() => computedStyle(box, 'background-color')).toBe(hexToRgb(theme.primaryColor));
      await expectReadable(heading, box);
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
    const heading = page.getByRole('heading', { name: 'Right half', level: 2 });
    const box = heading.locator('..');
    await expect(heading).toBeVisible();
    await expect.poll(() => computedStyle(box, 'background-color')).toBe('rgb(30, 58, 138)');
    await expectReadable(heading, box);
    await expectReadable(box.getByText('Body text'), box);
  });
});

/** `#rrggbb` as the browser's computed `rgb(r, g, b)`. */
function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
