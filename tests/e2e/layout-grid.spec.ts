import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { noHorizontalOverflow, rectOf, sameRow } from './helpers/layout';
import {
  DEFAULT_LAYOUT,
  MIN_HEIGHT_PX,
  canvasCell,
  canvasGrid,
  expectedSpanWidth,
  hero,
  isDesktop,
  openBuilder,
  ordered,
  publicCell,
  publicGrid,
} from './helpers/blocks';
import type { StoreApi } from './helpers/store';
import type { BlockSpan, StoreComponent } from '../../src/types/store';
import { storefrontUrl } from './helpers/store';

// The builder canvas and the public storefront share the same 12-column grid, so every
// case runs on both surfaces. `open` loads the surface and returns its grid and a cell finder.
interface Surface {
  name: string;
  open: (page: Page, api: StoreApi, blocks: StoreComponent[]) => Promise<{ grid: Locator; cell: (title: string) => Locator }>;
}

const SURFACES: Surface[] = [
  {
    name: 'public storefront',
    open: async (page, api, blocks) => {
      await api.saveDraft({ components: blocks });
      await api.publish();
      await page.goto(await storefrontUrl(api));
      const cell = (title: string) => publicCell(page, title);
      await expect(cell(firstTitle(blocks))).toBeVisible();
      return { grid: publicGrid(page), cell };
    },
  },
  {
    name: 'builder canvas',
    open: async (page, api, blocks) => {
      await api.saveDraft({ components: blocks });
      await openBuilder(page, blocks.length);
      return { grid: canvasGrid(page), cell: (title: string) => canvasCell(page, title) };
    },
  },
];

function firstTitle(blocks: StoreComponent[]): string {
  const first = blocks[0];
  if (first.type !== 'HERO') throw new Error('layout-grid blocks are heroes');
  return first.props.title;
}

const TOL = 2;

for (const surface of SURFACES) {
  test.describe(`grid on the ${surface.name}`, () => {
    test('two half-width blocks share a row on desktop and stack on mobile', async ({ owner }, info) => {
      const { grid, cell } = await surface.open(
        owner.page,
        owner.api,
        ordered([hero('a', 'Half Alpha', { span: 6 }), hero('b', 'Half Beta', { span: 6 })]),
      );
      const a = await rectOf(cell('Half Alpha'));
      const b = await rectOf(cell('Half Beta'));
      if (isDesktop(info)) {
        expect(sameRow(a, b, TOL)).toBe(true);
        expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(TOL);
        const half = await expectedSpanWidth(grid, 6);
        expect(a.width).toBeCloseTo(half, 0);
        expect(b.width).toBeCloseTo(half, 0);
      } else {
        // Below md every block is full width.
        expect(sameRow(a, b, TOL)).toBe(false);
        expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(TOL);
        expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - TOL);
        expect(a.width).toBeCloseTo((await rectOf(grid)).width, 0);
      }
      expect(await noHorizontalOverflow(owner.page)).toBe(true);
    });

    test('a third and a two-thirds block fill one row', async ({ owner }, info) => {
      test.skip(!isDesktop(info), 'Below md (768 px) every block is full width, so there is no shared row to measure.');
      const { grid, cell } = await surface.open(
        owner.page,
        owner.api,
        ordered([hero('a', 'Third Alpha', { span: 4 }), hero('b', 'Two thirds Beta', { span: 8 })]),
      );
      const g = await rectOf(grid);
      const a = await rectOf(cell('Third Alpha'));
      const b = await rectOf(cell('Two thirds Beta'));
      expect(sameRow(a, b, TOL)).toBe(true);
      // The pair spans the grid edge to edge.
      expect(Math.abs(a.x - g.x)).toBeLessThanOrEqual(TOL);
      expect(Math.abs(b.x + b.width - (g.x + g.width))).toBeLessThanOrEqual(TOL);
      expect(a.width).toBeCloseTo(await expectedSpanWidth(grid, 4), 0);
      expect(b.width).toBeCloseTo(await expectedSpanWidth(grid, 8), 0);
      // About 1:2 (the gaps make it slightly under half).
      expect(a.width / b.width).toBeGreaterThan(0.45);
      expect(a.width / b.width).toBeLessThan(0.55);
    });

    test('a large minimum height makes the block at least 32rem tall', async ({ owner }) => {
      const { cell } = await surface.open(
        owner.page,
        owner.api,
        ordered([hero('a', 'Tall Alpha', { minHeight: 'lg' }), hero('b', 'Short Beta')]),
      );
      const tall = await rectOf(cell('Tall Alpha'));
      const short = await rectOf(cell('Short Beta'));
      expect(tall.height).toBeGreaterThanOrEqual(MIN_HEIGHT_PX.lg - 0.5);
      expect(short.height).toBeLessThan(MIN_HEIGHT_PX.lg);
      // The hero box itself grows to fill the cell (less its my-4 margins).
      const box = await rectOf(cell('Tall Alpha').getByRole('heading', { name: 'Tall Alpha' }).locator('..'));
      expect(box.height).toBeGreaterThanOrEqual(MIN_HEIGHT_PX.lg - 32 - 0.5);
    });
  });
}

// An unknown span would render full width (blockClasses falls back), but the stored
// layout cannot hold one: the layout API rejects it, so the render fallback is not
// reachable through the app and is not tested here. This pins the guard instead.
test('the layout API rejects an invalid span', async ({ owner }) => {
  const bad: StoreComponent = { ...hero('a', 'Bad span'), layout: { ...DEFAULT_LAYOUT, span: 5 as unknown as BlockSpan } };
  await expect(owner.api.saveDraft({ components: [bad] })).rejects.toThrow(/invalid layout width/);
  expect((await owner.api.readDraft()).components ?? []).toHaveLength(0);
});
