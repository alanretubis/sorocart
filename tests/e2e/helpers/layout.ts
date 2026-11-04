import type { Locator, Page } from '@playwright/test';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function rectOf(locator: Locator): Promise<Rect> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`rectOf: element is not visible (${locator.toString()})`);
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

/** True when `b` sits to the right of `a` and their tops match within `tolerance` or they overlap vertically. */
export function sameRow(a: Rect, b: Rect, tolerance = 2): boolean {
  const toRight = b.x >= a.x + a.width - tolerance;
  const sameTop = Math.abs(a.y - b.y) <= tolerance;
  const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > tolerance;
  return toRight && (sameTop || overlap);
}

export async function noHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

export async function computedStyle(locator: Locator, prop: string): Promise<string> {
  return locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
}

/** Drags with real mouse events in small steps so dnd-kit's 5px activation distance is met. */
export async function dragWithMouse(
  page: Page,
  from: Locator,
  to: { x: number; y: number } | Locator,
  opts: { steps?: number } = {},
): Promise<void> {
  const steps = opts.steps ?? 12;
  const start = await rectOf(from);
  const sx = start.x + start.width / 2;
  const sy = start.y + start.height / 2;
  let tx: number;
  let ty: number;
  if ('x' in to && 'y' in to && typeof to.x === 'number') {
    tx = to.x;
    ty = to.y;
  } else {
    const end = await rectOf(to as Locator);
    tx = end.x + end.width / 2;
    ty = end.y + end.height / 2;
  }
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx + ((tx - sx) * i) / steps, sy + ((ty - sy) * i) / steps);
  }
  await page.mouse.up();
}

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Parses computed `rgb()` / `rgba()` colours (comma or space syntax). */
export function parseColor(input: string): Rgba {
  const m = input.trim().match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (!m) throw new Error(`parseColor: unsupported colour "${input}"`);
  const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: alpha };
}

function luminance({ r, g, b }: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two computed colours (alpha is ignored). */
export function contrastRatio(fg: string, bg: string): number {
  const l1 = luminance(parseColor(fg));
  const l2 = luminance(parseColor(bg));
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
