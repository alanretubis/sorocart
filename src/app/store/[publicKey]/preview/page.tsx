'use client';

import React from 'react';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { useProducts } from '@/hooks/useProducts';
import { useStorePublish } from '@/hooks/useStorePublish';
import { StorefrontView } from '@/components/storefront/StorefrontView';

export default function StorePreviewPage({ params }: { params: { publicKey: string } }) {
  const { components, theme, isLoading: layoutLoading } = useStoreLayout(params.publicKey);
  const { products, isLoading: productsLoading } = useProducts(params.publicKey);
  const { isPublishing, error, publish } = useStorePublish(params.publicKey);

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

  return (
    <div>
      <div className="sticky top-0 z-10 bg-amber-100 border-b border-amber-300 text-amber-900 text-sm px-4 py-3 flex items-center justify-between gap-4">
        <span>Preview — showing your unpublished draft, not what&apos;s currently live.</span>
        <button
          type="button"
          onClick={publish}
          disabled={isPublishing}
          className="px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition disabled:opacity-60 whitespace-nowrap"
        >
          {isPublishing ? 'Publishing...' : 'Publish Now'}
        </button>
      </div>
      {error && <p className="text-xs text-red-500 px-4 py-2">{error}</p>}
      <StorefrontView
        components={components}
        theme={theme}
        publicKey={params.publicKey}
        products={products}
        productsLoading={productsLoading}
      />
    </div>
  );
}
