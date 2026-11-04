'use client';

import React from 'react';
import { usePublishedStore } from '@/hooks/usePublishedStore';
import { useProducts } from '@/hooks/useProducts';
import { StorefrontView } from '@/components/storefront/StorefrontView';

export default function StorefrontPage({ params }: { params: { publicKey: string } }) {
  const { components, theme, pages, isLoading: layoutLoading, error } = usePublishedStore(params.publicKey);
  const { products, isLoading: productsLoading } = useProducts(params.publicKey);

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

  return (
    <StorefrontView
      components={components}
      theme={theme}
      publicKey={params.publicKey}
      products={products}
      productsLoading={productsLoading}
      pages={pages}
      basePath={`/store/${params.publicKey}`}
    />
  );
}
