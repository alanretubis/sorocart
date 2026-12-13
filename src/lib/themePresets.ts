import { StoreTheme } from '@/types/store';

export const THEME_PRESETS: { name: string; theme: StoreTheme }[] = [
  { name: 'Classic', theme: { primaryColor: '#3b82f6', backgroundColor: '#ffffff', textColor: '#1e293b', fontFamily: 'Inter' } },
  { name: 'Sunset', theme: { primaryColor: '#f97316', backgroundColor: '#fff7ed', textColor: '#7c2d12', fontFamily: 'Montserrat' } },
  { name: 'Forest', theme: { primaryColor: '#16a34a', backgroundColor: '#f0fdf4', textColor: '#14532d', fontFamily: 'Roboto' } },
  { name: 'Midnight', theme: { primaryColor: '#4f46e5', backgroundColor: '#0f172a', textColor: '#e2e8f0', fontFamily: 'Open Sans' } },
];

// The owner's font with a sans-serif fallback, so a face that is not loaded
// never drops the page into the browser's default serif.
export const fontStack = (theme: StoreTheme): string =>
  `${theme.fontFamily}, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;

// Older drafts and publications stored the brand alongside navigation links.
export function storeBrand(theme?: { brandName?: unknown } | null, navigation?: { brand?: unknown } | null): string {
  const brand = typeof theme?.brandName === 'string' ? theme.brandName : navigation?.brand;
  return typeof brand === 'string' ? brand.trim() : '';
}

// The theme of a store that has never saved one: the Classic preset.
export const DEFAULT_THEME: StoreTheme = { ...THEME_PRESETS[0].theme };
