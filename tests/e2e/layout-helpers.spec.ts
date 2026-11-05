import { expect, test } from '@playwright/test';
import { computedStyle, dragWithMouse, noHorizontalOverflow, rectOf } from './helpers/layout';

const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';

test('dragWithMouse moves in at least 5 increasing steps', async ({ page }) => {
  await page.setContent(`${VIEWPORT}
    <div id="box" style="position:absolute;left:20px;top:20px;width:60px;height:60px;background:#369"></div>
    <script>
      window.moves = [];
      const box = document.getElementById('box');
      let down = false;
      box.addEventListener('pointerdown', () => { down = true; });
      window.addEventListener('pointermove', (e) => { if (down) window.moves.push(e.clientX); });
      window.addEventListener('pointerup', () => { down = false; });
    </script>`);
  await dragWithMouse(page, page.locator('#box'), { x: 220, y: 60 });
  const moves = await page.evaluate(() => (window as unknown as { moves: number[] }).moves);
  expect(moves.length).toBeGreaterThanOrEqual(5);
  expect(moves).toEqual([...moves].sort((a, b) => a - b));
  expect(moves[moves.length - 1]).toBeCloseTo(220, 0);
});

test('dragWithMouse accepts a locator target and honours steps', async ({ page }) => {
  await page.setContent(`${VIEWPORT}
    <div id="a" style="position:absolute;left:10px;top:10px;width:40px;height:40px"></div>
    <div id="b" style="position:absolute;left:200px;top:100px;width:40px;height:40px"></div>
    <script>
      window.n = 0; let down = false;
      document.getElementById('a').addEventListener('pointerdown', () => { down = true; });
      window.addEventListener('pointermove', () => { if (down) window.n++; });
    </script>`);
  await dragWithMouse(page, page.locator('#a'), page.locator('#b'), { steps: 20 });
  expect(await page.evaluate(() => (window as unknown as { n: number }).n)).toBeGreaterThanOrEqual(20);
});

test('noHorizontalOverflow', async ({ page }) => {
  await page.setContent(`${VIEWPORT}<p>narrow</p>`);
  expect(await noHorizontalOverflow(page)).toBe(true);
  await page.setContent(`${VIEWPORT}<div style="width:2000px;height:10px"></div>`);
  expect(await noHorizontalOverflow(page)).toBe(false);
});

test('computedStyle and rectOf read real values', async ({ page }) => {
  await page.setContent(`${VIEWPORT}<div id="d" style="width:50px;height:30px;color:rgb(1, 2, 3)"></div>`);
  expect(await computedStyle(page.locator('#d'), 'color')).toBe('rgb(1, 2, 3)');
  const rect = await rectOf(page.locator('#d'));
  expect(rect.width).toBe(50);
  await page.setContent(`${VIEWPORT}<div id="h" style="display:none"></div>`);
  await expect(rectOf(page.locator('#h'))).rejects.toThrow(/not visible/);
});
