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

// The component with this layout; a default layout is stored as no layout key.
export function withLayout(c: StoreComponent, layout: BlockLayout): StoreComponent {
  if (!isDefaultLayout(layout)) return { ...c, layout };
  const rest = { ...c };
  delete rest.layout;
  return rest;
}

// Index of the last block in the grid row that holds block `index`, at md and
// up. Rows fill left to right and a block that would pass 12 columns starts a
// new row, as CSS grid auto-placement does with these spans.
export function rowEnd(spans: readonly number[], index: number): number {
  let used = 0;
  for (let i = 0; i < spans.length; i++) {
    const span = Math.min(Math.max(spans[i], 1), 12);
    if (used + span > 12) {
      if (i > index) return i - 1;
      used = 0;
    }
    used += span;
  }
  return spans.length - 1;
}

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#0f172a';
const BLACK_TEXT = '#000000';
const AA = 4.5;

export type ReadableText = typeof LIGHT_TEXT | typeof DARK_TEXT | typeof BLACK_TEXT;

// Text colour for this background, by WCAG contrast. White or dark slate,
// whichever is higher, when that reaches 4.5:1. Otherwise (mid-tones such as
// #7b7b7b, where both stop near 4.2:1) whichever of white, slate or pure black
// is highest, so black is used only when it beats both. That reaches 4.5:1
// wherever any of the three can; a few colours cannot reach it with any of them.
export function readableTextOn(hex: string): ReadableText {
  // Anything that is not #rgb or #rrggbb falls back to dark text.
  const full = /^#[0-9a-fA-F]{3}$/.test(hex) ? `#${hex.slice(1).split('').map((d) => d + d).join('')}` : hex;
  if (!HEX_COLOR.test(full)) return DARK_TEXT;
  const l = luminance(full);
  const withLight = 1.05 / (l + 0.05);
  const withDark = (l + 0.05) / (luminance(DARK_TEXT) + 0.05);
  const withBlack = (l + 0.05) / 0.05;
  const best = Math.max(withLight, withDark);
  if (best >= AA || withBlack <= best) return withLight > withDark ? LIGHT_TEXT : DARK_TEXT;
  return BLACK_TEXT;
}

// Nearest allowed span; on a tie the smaller span wins.
export function nearestSpan(n: number): BlockSpan {
  if (Number.isNaN(n)) return SPANS[0];
  // Clamp first: Infinity makes every distance Infinity, so nothing would win.
  n = Math.min(Math.max(n, SPANS[0]), SPANS[SPANS.length - 1]);
  let best = SPANS[0];
  for (const s of SPANS) if (Math.abs(s - n) < Math.abs(best - n)) best = s;
  return best;
}

// Every class below is a literal so Tailwind's scanner emits it. Never build a
// class name from a variable. Below `md` every block is full width.
const SPAN_CLASSES: Record<string, string> = {
  '3': 'col-span-12 md:col-span-3',
  '4': 'col-span-12 md:col-span-4',
  '6': 'col-span-12 md:col-span-6',
  '8': 'col-span-12 md:col-span-8',
  '9': 'col-span-12 md:col-span-9',
  '12': 'col-span-12',
};

// A non-auto height also lets the block's own box grow to fill the cell. The
// cell itself is always a flex column, as the old block list was, so blocks keep
// their width behaviour (the contact form shrinks to its content).
const MIN_HEIGHT_CLASSES: Record<string, string> = {
  sm: 'min-h-48',
  md: 'min-h-80',
  lg: 'min-h-[32rem]',
};

export const blockMinHeightClass = (minHeight: BlockLayout['minHeight']): string => MIN_HEIGHT_CLASSES[minHeight] ?? '';

const PADDING_CLASSES: Record<string, string> = {
  none: 'p-0',
  compact: 'p-4',
  spacious: 'p-16',
};

const CORNER_CLASSES: Record<string, string> = {
  square: 'rounded-none',
  rounded: 'rounded-2xl',
};

// Lookups fall back to the defaults, so a stored layout that bypassed
// validation (an unknown span, say) still renders as a full-width block.
export function blockClasses(layout: BlockLayout): string {
  const span = SPAN_CLASSES[String(layout.span)] ?? SPAN_CLASSES['12'];
  const height = blockMinHeightClass(layout.minHeight);
  return `flex flex-col min-w-0 ${span}${height ? ` ${height} [&>*]:flex-1` : ''}`;
}

export function paddingClass(layout: BlockLayout, fallback: string): string {
  return PADDING_CLASSES[String(layout.padding)] ?? fallback;
}

export function cornersClass(layout: BlockLayout, fallback: string): string {
  return CORNER_CLASSES[String(layout.corners)] ?? fallback;
}

// The owner's background, or null when none is set or it is not a #rrggbb colour.
export function backgroundOf(layout: BlockLayout): string | null {
  return layout.background && HEX_COLOR.test(layout.background) ? layout.background : null;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
