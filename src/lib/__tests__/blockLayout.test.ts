import { DEFAULT_LAYOUT, SPANS, isDefaultLayout, layoutOf, nearestSpan, readableTextOn } from '@/lib/blockLayout';
import { createComponent } from '@/lib/storeContent';
import { THEME_PRESETS } from '@/lib/themePresets';

const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('blockLayout', () => {
  test('layoutOf a block without layout is the default', () => {
    expect(layoutOf(createComponent('TEXT_BLOCK', 'a', 0))).toEqual({
      span: 12,
      minHeight: 'auto',
      padding: 'default',
      background: null,
      corners: 'default',
    });
    expect(layoutOf(createComponent('TEXT_BLOCK', 'a', 0))).toEqual(DEFAULT_LAYOUT);
  });
  test('layoutOf merges a partial layout over defaults', () => {
    const c = { ...createComponent('TEXT_BLOCK', 'a', 0), layout: { ...DEFAULT_LAYOUT, span: 6 as const } };
    expect(layoutOf(c)).toEqual({ ...DEFAULT_LAYOUT, span: 6 });
  });
  test('isDefaultLayout', () => {
    expect(isDefaultLayout(DEFAULT_LAYOUT)).toBe(true);
    expect(isDefaultLayout({ ...DEFAULT_LAYOUT, corners: 'square' })).toBe(false);
  });
  test('readableTextOn picks the higher-contrast colour', () => {
    expect(readableTextOn('#ffffff')).toBe('#0f172a');
    expect(readableTextOn('#000000')).toBe('#ffffff');
  });
  test('readableTextOn handles 3-digit, uppercase and malformed hex', () => {
    expect(readableTextOn('#fff')).toBe('#0f172a');
    expect(readableTextOn('#000')).toBe('#ffffff');
    expect(readableTextOn('#FFFFFF')).toBe('#0f172a');
    expect(readableTextOn('#4F46E5')).toBe('#ffffff');
    for (const bad of ['', 'red', '#12', '#12345', '#gggggg', '#1234567']) expect(readableTextOn(bad)).toBe('#0f172a');
  });
  test.each(THEME_PRESETS.map((p) => [p.name, p.theme.primaryColor]))('readable text on %s primary %s', (_n, hex) => {
    expect(contrast(hex, readableTextOn(hex))).toBeGreaterThanOrEqual(4.5);
  });
  test('nearestSpan snaps, ties to the smaller', () => {
    expect(nearestSpan(5)).toBe(4);
    expect(nearestSpan(7)).toBe(6);
    expect(nearestSpan(100)).toBe(12);
    expect(nearestSpan(0)).toBe(3);
    expect(nearestSpan(Infinity)).toBe(12);
    expect(nearestSpan(-Infinity)).toBe(3);
    expect(nearestSpan(NaN)).toBe(3);
    expect(nearestSpan(-5)).toBe(3);
    expect(nearestSpan(5.4)).toBe(6);
    expect(nearestSpan(4.9)).toBe(4);
    expect(nearestSpan(10.4)).toBe(9);
    for (const s of SPANS) expect(nearestSpan(s)).toBe(s);
  });
});

describe('grid classes', () => {
  const { blockClasses, paddingClass, cornersClass } = jest.requireActual('@/lib/blockLayout');
  test('each allowed span maps to a literal class', () => {
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 3 })).toContain('md:col-span-3');
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 4 })).toContain('md:col-span-4');
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 6 })).toContain('md:col-span-6');
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 8 })).toContain('md:col-span-8');
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 9 })).toContain('md:col-span-9');
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 12 })).not.toContain('md:');
    expect(blockClasses({ ...DEFAULT_LAYOUT, span: 6 })).toContain('col-span-12');
  });
  test('an unknown span falls back to full width', () => {
    const bad = { ...DEFAULT_LAYOUT, span: 5 as unknown as 6 };
    expect(blockClasses(bad)).toContain('col-span-12');
    expect(blockClasses(bad)).not.toContain('md:');
  });
  test('padding and corners fall back to the block own values when default', () => {
    expect(paddingClass(DEFAULT_LAYOUT, 'p-10')).toBe('p-10');
    expect(paddingClass({ ...DEFAULT_LAYOUT, padding: 'none' }, 'p-10')).toBe('p-0');
    expect(paddingClass({ ...DEFAULT_LAYOUT, padding: 'compact' }, 'p-10')).toBe('p-4');
    expect(paddingClass({ ...DEFAULT_LAYOUT, padding: 'spacious' }, 'p-10')).toBe('p-16');
    expect(cornersClass(DEFAULT_LAYOUT, 'rounded-lg')).toBe('rounded-lg');
    expect(cornersClass({ ...DEFAULT_LAYOUT, corners: 'square' }, 'rounded-lg')).toBe('rounded-none');
    expect(cornersClass({ ...DEFAULT_LAYOUT, corners: 'rounded' }, 'rounded-lg')).toBe('rounded-2xl');
  });
});
