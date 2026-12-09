'use client';

import React from 'react';
import { usePublishedStore } from '@/hooks/usePublishedStore';
import { useProducts } from '@/hooks/useProducts';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { LISTING_SLUG, selectPage } from '@/lib/storeContent';
import { parseListingParams } from '@/lib/productListing';

export function PublishedStorefront({ publicKey, slug, search }: { publicKey: string; slug?: string; search?: { q?: string | string[]; sort?: string | string[] } }) {
  const { components, theme, pages, navigation, isLoading: layoutLoading, error, isOffline } = usePublishedStore(publicKey, true);
  const { products, isLoading: productsLoading, isOffline: productsOffline } = useProducts(publicKey, true);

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

  // The results page is served at /products unless the owner has a page with that slug.
  const params = parseListingParams(search ?? {});
  const showListing = isLive && slug === LISTING_SLUG && !pages.some((p) => p.slug === LISTING_SLUG);

  return (
    <StorefrontView
      components={shown.components}
      theme={theme}
      publicKey={publicKey}
      products={products}
      productsLoading={productsLoading}
      offline={isOffline || productsOffline}
      pages={pages}
      navigation={isLive ? navigation : null}
      basePath={`/store/${publicKey}`}
      pageNotFound={shown.pageNotFound}
      activeSlug={isLive ? slug ?? null : null}
      listing={showListing ? { query: params.q, sort: params.sort } : undefined}
    />
  );
}
