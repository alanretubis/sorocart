'use client';

import React from 'react';
import { StoreComponent, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';

interface Props {
  components: StoreComponent[];
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
}

export function StorefrontView({ components, theme, publicKey, products, productsLoading, pages, basePath }: Props) {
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
                publicKey={publicKey}
                products={products}
                productsLoading={productsLoading}
                pages={pages}
                basePath={basePath}
              />
            ))}
          </div>
        )}
        <footer className="mt-12 px-4 py-3 rounded-lg border-t border-slate-200 bg-slate-50 text-center text-xs text-slate-600">Powered by SoroCart · Built on Stellar</footer>
      </div>
    </div>
  );
}
