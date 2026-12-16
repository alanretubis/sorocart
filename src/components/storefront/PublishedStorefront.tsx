'use client';

import React from 'react';
import { usePublishedStore } from '@/hooks/usePublishedStore';
import { useProducts } from '@/hooks/useProducts';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { StoreUnavailable } from '@/components/storefront/StoreUnavailable';
import { LISTING_SLUG, selectPage } from '@/lib/storeContent';
import { parseListingParams, type ListingSearch } from '@/lib/productListing';
import { storefrontPath, type StorefrontStore } from '@/lib/stores/paths';

// The live storefront of one store. Its data is read by handle (a handle is a public store value the
// storefront APIs accept, as `publicKey` too until the offline cache moves to `store=`).
export function PublishedStorefront({ store, slug, search }: { store: StorefrontStore; slug?: string; search?: ListingSearch }) {
  const { components, theme, pages, navigation, isLoading: layoutLoading, error, isOffline, available } = usePublishedStore(store.handle, true);
  const { products, isLoading: productsLoading, isOffline: productsOffline } = useProducts(store.handle, true);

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

  // The server renders the unavailable page itself (src/app/s/[handle]); this covers a page opened before.
  if (available === false) return <StoreUnavailable />;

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
      store={store}
      products={products}
      productsLoading={productsLoading}
      offline={isOffline || productsOffline}
      pages={pages}
      navigation={isLive ? navigation : null}
      basePath={storefrontPath(store.handle)}
      pageNotFound={shown.pageNotFound}
      activeSlug={isLive ? slug ?? null : null}
      listing={showListing ? { query: params.q, sort: params.sort, filters: params } : undefined}
    />
  );
}
