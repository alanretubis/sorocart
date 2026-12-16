import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { NavLink, StoreComponent, StoreNavigation, StorePage } from '../../../src/types/store';
import { rectOf } from './layout';

// Mirrors HOME_PAGE_ID in src/lib/storeContent.ts.
export const HOME_PAGE_ID = 'home';

// ---- Draft factories ----

export const storePage = (id: string, title: string, slug: string, components: StoreComponent[] = []): StorePage => ({
  id,
  title,
  slug,
  components,
});

export const pageLink = (id: string, label: string, pageId: string): NavLink => ({
  id,
  label,
  target: { kind: 'page', pageId },
});

export const navbar = (links: NavLink[], brand = 'Test brand'): StoreNavigation => ({ style: 'navbar', brand, links });

// ---- Store settings dialog: each tab holds one card under its h3 ----

type SettingsTab = 'Pages' | 'Navigation' | 'Identity' | 'Storefront' | 'Sign-in' | 'Dashboard';

export async function openBuilderStoreMenu(page: Page): Promise<void> {
  const menu = page.locator('[data-builder-store-menu]');
  await expect(menu).toBeVisible();
  if (await menu.getAttribute('open') === null) await menu.locator('summary').click();
}

/** Opens Store settings (if closed) on the given tab and returns the dialog. The page behind it is hidden from the accessibility tree while it is open. */
export async function openStoreSettings(page: Page, tab: SettingsTab): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: 'Store settings' });
  if (!(await dialog.isVisible())) {
    await openBuilderStoreMenu(page);
    const trigger = tab === 'Pages' ? 'Manage pages' : tab === 'Navigation' ? 'Store navigation' : 'Store settings';
    await page.getByRole('button', { name: trigger, exact: true }).click();
  }
  await dialog.getByRole('tab', { name: tab, exact: true }).click();
  return dialog;
}

/** Closes Store settings with Escape, so the builder behind it can be read and used again. */
export async function closeStoreSettings(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Store settings' });
  if (await dialog.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
}

const panel = (page: Page, heading: string): Locator =>
  page.getByRole('heading', { name: heading, exact: true, level: 3 }).locator('..');

export const pagesPanel = (page: Page): Locator => panel(page, 'Pages');
export const navigationPanel = (page: Page): Locator => panel(page, 'Navigation');

/** The sortable page rows (Home is fixed above them). */
export const pageRows = (page: Page): Locator => pagesPanel(page).locator('[data-sortable-item]');
export const pageTitles = (page: Page): Locator => pageRows(page).locator('button[aria-pressed]');

/** The rows of the navigation editor, in DOM order. */
export const navRows = (page: Page): Locator => navigationPanel(page).locator('[data-sortable-item]');

/** The values of the navigation editor's label fields, in DOM order. */
export const navLabels = (page: Page): Promise<string[]> =>
  navigationPanel(page)
    .getByLabel(/^Label for link \d+$/)
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));

/** The storefront's navigation bar (preview or live). */
export const storeNav = (page: Page): Locator => page.getByRole('navigation', { name: 'Store navigation' });

// ---- Drags ----

/** Scrolls the element to the vertical centre of the viewport. */
export async function scrollToCentre(el: Locator): Promise<void> {
  await el.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
}

/**
 * True when the element's centre is inside the middle 60% of the viewport, where dnd-kit does
 * not auto-scroll the window during a pointer drag.
 */
export async function inMiddleBand(page: Page, el: Locator): Promise<boolean> {
  const height = await page.evaluate(() => window.innerHeight);
  const r = await rectOf(el);
  const centre = r.y + r.height / 2;
  return centre > height * 0.2 && centre < height * 0.8;
}

/** True once a sortable item has been shifted out of its place by a drag in progress. */
export const isShifted = (item: Locator): Promise<boolean> =>
  item.evaluate((el) => {
    // dnd-kit writes translate3d(<x>px, <y>px, 0); any non-zero x or y means it moved.
    const m = (el as HTMLElement).style.transform.match(/translate3d\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px/);
    return m !== null && (Number(m[1]) !== 0 || Number(m[2]) !== 0);
  });

/** Follows the toolbar Products link to the products page (as an owner would) and returns its main region. */
export async function openProductManager(page: Page): Promise<Locator> {
  await openBuilderStoreMenu(page);
  const link = page.getByRole('link', { name: /^Products/ });
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect(page).toHaveURL(/\/products(\?store=[^&]+)?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
  return page.getByRole('main');
}

// ---- Store switcher: a disclosure from sm up, a Select on phones ----

/** True below Tailwind's sm breakpoint, where the store switcher is a Select. */
export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1280) < 640;

/** Opens the store switcher's list of stores (the disclosure, or the Select on phones). */
export async function openStoreSwitcher(page: Page): Promise<void> {
  if (isPhone(page)) {
    await page.getByRole('combobox', { name: 'Store', exact: true }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    return;
  }
  const switcher = page.locator('[data-store-switcher]');
  await expect(switcher).toBeVisible();
  if (await switcher.getAttribute('open') === null) await switcher.locator('summary').click();
}

/** The store's entry in the open switcher (an option on phones, a button otherwise), by its label. */
export function storeChoice(page: Page, label: string): Locator {
  const name = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  return isPhone(page) ? page.getByRole('option', { name }) : page.locator('[data-store-switcher]').getByRole('button', { name });
}

/** The Create store control in the open switcher. */
export function createStoreChoice(page: Page): Locator {
  return isPhone(page)
    ? page.getByRole('option', { name: 'Create store', exact: true })
    : page.locator('[data-store-switcher]').getByRole('button', { name: 'Create store', exact: true });
}

/** Switches the builder (or an owner page) to the store with this label. */
export async function switchStore(page: Page, label: string): Promise<void> {
  await openStoreSwitcher(page);
  await storeChoice(page, label).click();
}

/** Creates a store through the switcher's dialog and waits for the dialog to close. */
export async function createStoreInUi(page: Page, name: string, handle?: string): Promise<void> {
  await openStoreSwitcher(page);
  await createStoreChoice(page).click();
  const dialog = page.getByRole('dialog', { name: 'Create store' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Store name').fill(name);
  if (handle !== undefined) await dialog.getByLabel('Store address').fill(handle);
  await expect(dialog.getByText(/is available\.$/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Create store', exact: true }).click();
  await expect(dialog).toBeHidden();
}
