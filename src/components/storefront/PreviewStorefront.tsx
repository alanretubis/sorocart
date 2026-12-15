'use client';

import React, { useState } from 'react';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { useProducts } from '@/hooks/useProducts';
import { useStorePublish } from '@/hooks/useStorePublish';
import { LoadFailed } from '@/components/builder/LoadFailed';
import { StorefrontView } from '@/components/storefront/StorefrontView';
import { LISTING_SLUG, selectPage } from '@/lib/storeContent';
import { parseListingParams, type ListingSearch, listingHref } from '@/lib/productListing';
import { ACCOUNT_CHANGED_MESSAGE } from '@/lib/ownerFetch';
import { storefrontPath, type StorefrontStore } from '@/lib/stores/paths';

// Takes keyboard focus when a product retry worked: the preview has no main region of its own.
const BANNER_ID = 'draft-preview-banner';

type PublishFeedback = 'published' | 'draft-changed' | 'check-failed' | null;

// The owner's draft of one store. `storeId` names it in the owner APIs, which check the session owns it.
// `accountId` is the store's account: the preview layout shows this page to that account only, so it is the one
// the page works as, even if another tab signs in to a different one later.
export function PreviewStorefront({ store, accountId, storeId, slug, search }: { store: StorefrontStore; accountId: string; storeId: string; slug?: string; search?: ListingSearch }) {
  const {
    components,
    theme,
    pages,
    navigation,
    isLoading: layoutLoading,
    loadError,
    authError,
    accountChanged,
    retryLoad,
    refreshDraft,
  } = useStoreLayout(accountId, { storeId });
  const { products, isLoading: productsLoading, loadFailed: productsFailed, loadMessage: productsMessage, retryLoad: retryProducts } = useProducts(accountId, false, storeId);
  const { error: publishError, publish, walletRequired } = useStorePublish(accountId, undefined, storeId);
  // Publishing from an account without a wallet is refused; the wallet is connected in the builder.
  const error = publishError ?? (walletRequired ? 'Connect a wallet to publish. Open the builder to connect one.' : null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<PublishFeedback>(null);

  // Publishing copies whatever the draft is on the server, so first make sure
  // that is what this page is showing. Every click starts from no feedback, and
  // a refresh is the only way the draft here changes, so "Published" can't
  // outlive the draft it refers to.
  const handlePublish = async () => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await refreshDraft();
      if (result === 'changed') {
        setFeedback('draft-changed');
      } else if (result === 'failed') {
        setFeedback('check-failed');
      } else if (await publish()) {
        setFeedback('published');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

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

  if (loadError || authError) {
    return (
      <div className="max-w-4xl mx-auto p-8 text-center" role="alert">
        <p className="text-slate-700 mb-4">{accountChanged ? ACCOUNT_CHANGED_MESSAGE : "We couldn't load your private draft. Sign in again in the builder, then try again."}</p>
        <button
          type="button"
          onClick={retryLoad}
          className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
        >
          Try again
        </button>
      </div>
    );
  }

  const shown = selectPage(components, pages, slug);
  // The results page is served at /products unless the owner has a page with that slug.
  const params = parseListingParams(search ?? {});
  const showListing = slug === LISTING_SLUG && !pages.some((p) => p.slug === LISTING_SLUG);
  // Publishing copies the draft, so the live page exists exactly when this
  // draft still has it; otherwise send shoppers Home.
  const live = storefrontPath(store.handle);
  let liveHref = slug && !shown.pageNotFound ? storefrontPath(store.handle, slug) : live;
  if (showListing) liveHref = listingHref(live, params);

  return (
    <div>
      <div className="sticky top-0 z-10 bg-amber-100 border-b border-amber-300 text-amber-900 text-sm px-4 py-3 flex items-center justify-between gap-4">
        <span id={BANNER_ID} tabIndex={-1} className="focus:outline-none">Preview — this is your draft. Shoppers see your last published version.</span>
        <button
          type="button"
          onClick={handlePublish}
          disabled={isSubmitting}
          className="px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition disabled:opacity-60 whitespace-nowrap"
        >
          {isSubmitting ? 'Publishing...' : 'Publish Now'}
        </button>
      </div>
      {feedback === 'draft-changed' && (
        <p className="text-sm text-amber-900 bg-amber-50 px-4 py-2" role="status">
          Your draft changed since this page loaded. Review it below, then publish.
        </p>
      )}
      {feedback === 'check-failed' && (
        <p className="text-sm text-red-700 bg-red-50 px-4 py-2" role="alert">
          {accountChanged ? ACCOUNT_CHANGED_MESSAGE : "Couldn't check your latest draft, so nothing was published. Please try again."}
        </p>
      )}
      {feedback === 'published' && (
        <p className="text-sm text-green-800 bg-green-50 px-4 py-2" role="status">
          Published.{' '}
          <a href={liveHref} className="font-medium underline">
            View live store
          </a>
        </p>
      )}
      {/* The hook keeps its last error until the next publish attempt; only
          show it when it belongs to the attempt that just finished. */}
      {error && !isSubmitting && feedback === null && (
        <p className="text-sm text-red-700 bg-red-50 px-4 py-2" role="alert">{error}</p>
      )}
      {productsFailed && <div className="px-4 py-3"><LoadFailed what="products" message={productsMessage} onRetry={retryProducts} focusId={BANNER_ID} /></div>}
      <StorefrontView
        components={shown.components}
        theme={theme}
        store={store}
        products={products}
        productsLoading={productsLoading}
        pages={pages}
        navigation={navigation}
        basePath={storefrontPath(store.handle, 'preview')}
        pageNotFound={shown.pageNotFound}
        activeSlug={slug ?? null}
        listing={showListing ? { query: params.q, sort: params.sort, filters: params } : undefined}
        preview
      />
    </div>
  );
}
