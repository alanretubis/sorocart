import { BlockLayout, BlockSpan, StoreComponent } from '@/types/store';

export const SPANS: readonly BlockSpan[] = [3, 4, 6, 8, 9, 12];
export const MIN_HEIGHTS: readonly BlockLayout['minHeight'][] = ['auto', 'sm', 'md', 'lg'];
export const PADDINGS: readonly BlockLayout['padding'][] = ['default', 'none', 'compact', 'spacious'];
export const CORNERS: readonly BlockLayout['corners'][] = ['default', 'square', 'rounded'];
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_LAYOUT: BlockLayout = {
  span: 12,
  minHeight: 'auto',
  padding: 'default',
  background: null,
  corners: 'default',
};

export const layoutOf = (c: StoreComponent): BlockLayout => ({ ...DEFAULT_LAYOUT, ...c.layout });

export const isDefaultLayout = (l: BlockLayout): boolean =>
  l.span === DEFAULT_LAYOUT.span &&
  l.minHeight === DEFAULT_LAYOUT.minHeight &&
  l.padding === DEFAULT_LAYOUT.padding &&
  l.background === DEFAULT_LAYOUT.background &&
  l.corners === DEFAULT_LAYOUT.corners;

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#0f172a';

// Whichever of white or dark slate has the higher WCAG contrast on this colour.
export function readableTextOn(hex: string): '#ffffff' | '#0f172a' {
  const l = luminance(hex);
  const withLight = 1.05 / (l + 0.05);
  const withDark = (l + 0.05) / (luminance(DARK_TEXT) + 0.05);
  return withLight > withDark ? LIGHT_TEXT : DARK_TEXT;
}

// Nearest allowed span; on a tie the smaller span wins.
export function nearestSpan(n: number): BlockSpan {
  let best = SPANS[0];
  for (const s of SPANS) if (Math.abs(s - n) < Math.abs(best - n)) best = s;
  return best;
}
