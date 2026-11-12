import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { computedStyle, contrastRatio, rectOf } from './helpers/layout';
import { canvasCell, canvasGrid, canvasTitles, clickEdit, expectedSpanWidth, hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import type { StoreApi } from './helpers/store';
import type { StoreComponent } from '../../src/types/store';

const HERO_TITLE = 'Original hero';

async function openHero(page: Page, api: StoreApi): Promise<void> {
  await api.saveDraft({ components: ordered([hero('h1', HERO_TITLE)]) });
  await openBuilder(page, 1);
  await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
}

const heroOf = (components: StoreComponent[]) => {
  const c = components[0];
  if (c?.type !== 'HERO') throw new Error('expected a hero block first');
  return c;
};

async function chooseOption(page: Page, label: string, option: string): Promise<void> {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test('editing the hero title updates the canvas at once, keeps focus and survives a reload', async ({ owner }) => {
  const { page, api } = owner;
  await openHero(page, api);
  const title = page.getByLabel('Title', { exact: true });
  await title.fill('');
  await title.pressSequentially('Fresh title');
  // Every keystroke re-renders the block and saves, yet the field keeps focus.
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Fresh title');
  await expect(canvasTitles(page)).toHaveText(['Fresh title']);
  await expect.poll(async () => heroOf((await api.readDraft()).components).props.title).toBe('Fresh title');
  await page.reload();
  await expect(canvasTitles(page)).toHaveText(['Fresh title']);
});

test('Width Half in the Layout tab makes the block about half the grid', async ({ owner }, info) => {
  const { page, api } = owner;
  await openHero(page, api);
  await page.getByRole('tab', { name: 'Layout' }).click();
  await chooseOption(page, 'Width', 'Half (6 of 12)');
  const grid = canvasGrid(page);
  const cell = canvasCell(page, HERO_TITLE);
  // Below md (mobile project) every block is full width whatever its span.
  const expected = isDesktop(info) ? await expectedSpanWidth(grid, 6) : (await rectOf(grid)).width;
  await expect.poll(async () => Math.abs((await rectOf(cell)).width - expected)).toBeLessThanOrEqual(1);
  if (isDesktop(info)) expect((await rectOf(cell)).width / (await rectOf(grid)).width).toBeCloseTo(0.5, 1);
  await expect.poll(async () => heroOf((await api.readDraft()).components).layout?.span).toBe(6);
});

test('a background colour from the Layout tab is rendered with readable text', async ({ owner }) => {
  const { page, api } = owner;
  await openHero(page, api);
  await page.getByRole('tab', { name: 'Layout' }).click();
  const field = page.getByLabel('Background colour', { exact: true });
  await field.pressSequentially('#1e3a8a');
  await expect(field).toBeFocused();
  const heading = canvasCell(page, HERO_TITLE).getByRole('heading', { name: HERO_TITLE });
  const box = heading.locator('..');
  await expect.poll(() => computedStyle(box, 'background-color')).toBe('rgb(30, 58, 138)');
  const text = await computedStyle(heading, 'color');
  expect(contrastRatio(text, await computedStyle(box, 'background-color'))).toBeGreaterThanOrEqual(4.5);
  await expect.poll(async () => heroOf((await api.readDraft()).components).layout?.background).toBe('#1e3a8a');
});

test('Reset layout restores the default and drops the stored layout', async ({ owner }) => {
  const { page, api } = owner;
  await openHero(page, api);
  await page.getByRole('tab', { name: 'Layout' }).click();
  await chooseOption(page, 'Width', 'Half (6 of 12)');
  await chooseOption(page, 'Minimum height', 'Large');
  await expect.poll(async () => heroOf((await api.readDraft()).components).layout?.minHeight).toBe('lg');
  const reset = page.getByRole('button', { name: 'Reset layout' });
  await reset.click();
  await expect(page.getByLabel('Width', { exact: true })).toHaveText('Full width (12 of 12)');
  await expect(page.getByLabel('Minimum height', { exact: true })).toHaveText('Auto');
  await expect(reset).toBeDisabled();
  const grid = canvasGrid(page);
  await expect.poll(async () => Math.abs((await rectOf(canvasCell(page, HERO_TITLE))).width - (await rectOf(grid)).width)).toBeLessThanOrEqual(1);
  await expect.poll(async () => 'layout' in heroOf((await api.readDraft()).components)).toBe(false);
});

test('opening the Layout tab alone adds no layout to the block', async ({ owner }) => {
  const { page, api } = owner;
  await openHero(page, api);
  await page.getByRole('tab', { name: 'Layout' }).click();
  await expect(page.getByLabel('Width', { exact: true })).toHaveText('Full width (12 of 12)');
  // A content edit forces a save of the whole block, so the check reads what the builder wrote.
  await page.getByRole('tab', { name: 'Content' }).click();
  await page.getByLabel('Subtitle', { exact: true }).fill('Saved subtitle');
  await expect.poll(async () => heroOf((await api.readDraft()).components).props.subtitle).toBe('Saved subtitle');
  expect('layout' in heroOf((await api.readDraft()).components)).toBe(false);
});
