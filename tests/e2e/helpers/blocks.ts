import type { Locator, Page, TestInfo } from '@playwright/test';
import type { BlockLayout, StoreComponent } from '../../../src/types/store';
import { computedStyle, rectOf } from './layout';

// Mirrors DEFAULT_LAYOUT in src/lib/blockLayout.ts. Kept here so the tests state the
// values they expect instead of importing them from the code under test.
export const DEFAULT_LAYOUT: BlockLayout = {
  span: 12,
  minHeight: 'auto',
  padding: 'default',
  background: null,
  corners: 'default',
};

/** Pixel min-heights from MIN_HEIGHT_CLASSES (min-h-48, min-h-80, min-h-[32rem]). */
export const MIN_HEIGHT_PX: Record<Exclude<BlockLayout['minHeight'], 'auto'>, number> = { sm: 192, md: 320, lg: 512 };

type LayoutPatch = Partial<BlockLayout>;
const layoutOf = (patch?: LayoutPatch): { layout?: BlockLayout } => (patch ? { layout: { ...DEFAULT_LAYOUT, ...patch } } : {});

// Factories take a position of 0; `ordered` assigns the real positions from the array order.
export const hero = (id: string, title: string, layout?: LayoutPatch): StoreComponent => ({
  id,
  position: 0,
  type: 'HERO',
  props: { title, subtitle: '', buttonLabel: '', buttonLink: null, align: 'center' },
  ...layoutOf(layout),
});

export const textBlock = (id: string, heading: string, layout?: LayoutPatch): StoreComponent => ({
  id,
  position: 0,
  type: 'TEXT_BLOCK',
  props: { heading, content: 'Body text' },
  ...layoutOf(layout),
});

export const ordered = (blocks: StoreComponent[]): StoreComponent[] => blocks.map((b, position) => ({ ...b, position }));

/** The visible title of each block (hero h1, text heading h2), in order. */
export const titlesOf = (draft: { components: StoreComponent[] }): string[] =>
  draft.components.map((c) => (c.type === 'HERO' ? c.props.title : c.type === 'TEXT_BLOCK' ? c.props.heading : c.type));

export const isDesktop = (info: TestInfo): boolean => info.project.name === 'desktop';

// ---- Builder canvas ----

export const canvasGrid = (page: Page): Locator => page.locator('[data-block-grid]');
export const canvasCells = (page: Page): Locator => page.locator('[data-block-cell]');
export const canvasCell = (page: Page, title: string): Locator => canvasCells(page).filter({ hasText: title });
/** Block titles on the canvas, in DOM order (the drag overlay is not a cell, so it never counts). */
export const canvasTitles = (page: Page): Locator => canvasCells(page).locator(':is(h1, h2)');

/** Closes the floating settings pane through its visible toggle before canvas pointer input. */
export async function hideSettingsPanel(page: Page): Promise<void> {
  const hideSettings = page.getByRole('button', { name: 'Hide settings panel', exact: true });
  if (await hideSettings.isVisible()) await hideSettings.click();
}

/** Closes the floating library sidebar through its visible toggle before pointer input. */
export async function hideSidebar(page: Page): Promise<void> {
  const hide = page.getByRole('button', { name: 'Hide sidebar', exact: true });
  if (await hide.isVisible()) await hide.click();
}

/** A floating pane can cover canvas controls; close it through its visible toggle before pointer interaction. */
export async function clickEdit(page: Page, button: Locator): Promise<void> {
  const isOpen = await button.getAttribute('aria-expanded') === 'true';
  if (!isOpen) await hideSettingsPanel(page);
  await button.click();
}

/** Opens the builder and waits until the saved blocks are on the canvas. */
export async function openBuilder(page: Page, blockCount: number): Promise<void> {
  await page.goto('/');
  await page.getByRole('heading', { name: /^Editing:/ }).waitFor();
  if (blockCount > 0) await canvasCells(page).nth(blockCount - 1).waitFor();
}

// ---- Public storefront ----

export const publicGrid = (page: Page): Locator => page.locator('div.grid.grid-cols-12');
export const publicCell = (page: Page, title: string): Locator => publicGrid(page).locator('> div').filter({ hasText: title });

// ---- Grid geometry ----

export async function gridGap(grid: Locator): Promise<number> {
  const gap = parseFloat(await computedStyle(grid, 'column-gap'));
  if (!Number.isFinite(gap)) throw new Error('gridGap: column-gap is not a length');
  return gap;
}

/** Width a cell spanning `span` of 12 columns should have in a grid of this width and gap. */
export async function expectedSpanWidth(grid: Locator, span: number): Promise<number> {
  const { width } = await rectOf(grid);
  const gap = await gridGap(grid);
  const column = (width - 11 * gap) / 12;
  return span * column + (span - 1) * gap;
}
