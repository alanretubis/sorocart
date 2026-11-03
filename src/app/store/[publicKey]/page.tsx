'use client';

import React from 'react';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { useProducts } from '@/hooks/useProducts';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';

export default function StorefrontPage({ params }: { params: { publicKey: string } }) {
  const { components, theme, isLoading: layoutLoading } = useStoreLayout(params.publicKey);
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

  return (
    <div
      className="min-h-screen w-full transition-colors duration-300"
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}
    >
      <div className="max-w-4xl mx-auto p-8" style={{ fontFamily: theme.fontFamily }}>
        {components.length === 0 ? (
          <div className="text-center p-10 text-slate-500">This store hasn&apos;t been set up yet.</div>
        ) : (
          <div className="flex flex-col gap-4">
            {components.map((component) => (
              <ComponentRenderer
                key={component.id}
                component={component}
                theme={theme}
                publicKey={params.publicKey}
                products={products}
                productsLoading={productsLoading}
              />
            ))}
          </div>
        )}
        <footer className="mt-12 px-4 py-3 rounded-lg border-t border-slate-200 bg-slate-50 text-center text-xs text-slate-600">Powered by SoroCart · Built on Stellar</footer>
      </div>
    </div>
  );
}
