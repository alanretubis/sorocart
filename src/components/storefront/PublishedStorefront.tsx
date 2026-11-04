'use client';

import React from 'react';
import { usePublishedStore } from '@/hooks/usePublishedStore';
import { useProducts } from '@/hooks/useProducts';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { selectPage } from '@/lib/storeContent';

export function PublishedStorefront({ publicKey, slug }: { publicKey: string; slug?: string }) {
  const { components, theme, pages, navigation, isLoading: layoutLoading, error } = usePublishedStore(publicKey);
  const { products, isLoading: productsLoading } = useProducts(publicKey);

  if (layoutLoading) {
    return (
      <div className="max-w-4xl mx-auto p-8 flex flex-col gap-4" role="status">
        <span className="sr-only">Loading store...</span>
        <div className="h-24 bg-slate-200 rounded-lg animate-pulse" />
        <div className="h-24 bg-slate-200 rounded-lg animate-pulse" />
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

  // Nothing published at all: the whole store isn't live, so any address says
  // so rather than claiming that one page is missing.
  const isLive = components.length > 0 || pages.length > 0;
  const shown = isLive ? selectPage(components, pages, slug) : { components: [], pageNotFound: false };

  return (
    <StorefrontView
      components={shown.components}
      theme={theme}
      publicKey={publicKey}
      products={products}
      productsLoading={productsLoading}
      pages={pages}
      navigation={isLive ? navigation : null}
      basePath={`/store/${publicKey}`}
      pageNotFound={shown.pageNotFound}
      activeSlug={isLive ? slug ?? null : null}
    />
  );
}
