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

const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const isLocator = (t: { x: number; y: number } | Locator): t is Locator => 'boundingBox' in t;

/**
 * Drags with real mouse events in small steps so dnd-kit's 5px activation distance is met.
 * `beforeRelease` runs with the button still down at the target, so a test can wait for the
 * page to show the drop target (as a person would) before letting go.
 */
export async function dragWithMouse(
  page: Page,
  from: Locator,
  to: { x: number; y: number } | Locator,
  opts: { steps?: number; beforeRelease?: () => Promise<void> } = {},
): Promise<void> {
  const steps = opts.steps ?? 12;
  const start = await rectOf(from);
  const { x: sx, y: sy } = centre(start);
  const target = isLocator(to) ? centre(await rectOf(to)) : to;
  const { x: tx, y: ty } = target;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(sx + ((tx - sx) * i) / steps, sy + ((ty - sy) * i) / steps);
  }
  if (opts.beforeRelease) await opts.beforeRelease();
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

/** WCAG contrast ratio between two opaque computed colours; throws on alpha < 1 (composite it first). */
export function contrastRatio(fg: string, bg: string): number {
  const opaque = (c: string): Rgba => {
    const parsed = parseColor(c);
    if (parsed.a < 1) throw new Error(`contrastRatio: "${c}" has alpha < 1; composite it onto its backdrop first`);
    return parsed;
  };
  const l1 = luminance(opaque(fg));
  const l2 = luminance(opaque(bg));
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Switches the page to the light or dark scheme (the media setting and the `dark` class the app uses) and waits for
 * the colour transitions the pages run to finish, so an accessibility scan never measures half-faded colours.
 */
export async function setColorScheme(page: Page, scheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.evaluate((s) => document.documentElement.classList.toggle('dark', s === 'dark'), scheme);
  await waitForTransitions(page);
}

/** Waits for running colour transitions (e.g. after the theme toggle) to finish, so a scan measures final colours. */
export async function waitForTransitions(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}
