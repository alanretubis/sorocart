'use client';

import { createContext, useContext } from 'react';
import type { StoreTheme } from '@/types/store';

// The store's theme, for shopper pages (cart, checkout, order) that accent with the store's own colour.
export const StoreThemeContext = createContext<StoreTheme | null>(null);

export function useStoreTheme(): StoreTheme | null {
  return useContext(StoreThemeContext);
}
