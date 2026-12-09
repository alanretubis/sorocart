'use client';

import React from 'react';
import { usePublishedStore } from '@/hooks/usePublishedStore';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { StoreThemeContext } from '@/components/storefront/storeTheme';

// Frames shopper pages (cart, checkout, order) in the store's own theme and navigation, with the
// shopper controls, so they look like part of the store.
export function ShopperPage({ publicKey, children }: { publicKey: string; children: React.ReactNode }) {
  const { theme, pages, navigation, isLoading, error } = usePublishedStore(publicKey);

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto p-8" role="status">
        <span className="sr-only">Loading store...</span>
        <div className="h-24 bg-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 text-center text-slate-600" role="alert">
        This store is temporarily unavailable. Please try again shortly.
      </div>
    );
  }
  return (
    <StorefrontView
      components={[]}
      theme={theme}
      publicKey={publicKey}
      products={[]}
      productsLoading={false}
      pages={pages}
      navigation={navigation}
      basePath={`/store/${publicKey}`}
      pageNotFound={false}
      activeSlug={null}
      custom={<StoreThemeContext.Provider value={theme}>{children}</StoreThemeContext.Provider>}
    />
  );
}
