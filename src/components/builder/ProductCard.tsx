'use client';

import React from 'react';
import { ProductDTO } from '@/types/product';
import { validSalePrice } from '@/lib/productCollections';
import { useCart } from '@/hooks/useCart';
import { ApproximatePrice } from '@/components/storefront/ApproximatePrice';
import { Button } from '@/components/ui/button';

const amount = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 7, useGrouping: false });

export const ProductCard = ({ product }: { product: ProductDTO }) => {
  // Only on a live store page: the builder canvas and the owner preview have no cart.
  const cart = useCart();
  const [whole, fraction = '00'] = amount(product.priceAmount).split('.');
  // Guards legacy or hand-edited rows: only a finite amount above the price is a sale.
  const was = validSalePrice(product);
  return (
    <div className="flex flex-col p-4 bg-white rounded-md border border-slate-200 hover:shadow-md transition-shadow">
      {product.imageUrl ? (
        <img src={product.imageUrl} alt={product.name} className="w-full h-44 object-contain mb-3" />
      ) : (
        <div className="w-full h-44 bg-slate-100 mb-3 flex items-center justify-center">
          <span className="text-xs text-slate-600">No image</span>
        </div>
      )}
      <p className="text-sm font-medium text-[#007185] line-clamp-2 break-words" title={product.name}>
        {product.name}
      </p>
      {product.description && <p className="text-xs text-slate-500 mt-1 line-clamp-2 break-words">{product.description}</p>}
      {was !== null && <span className="mt-2 self-start rounded bg-[#b12704] px-1.5 py-0.5 text-xs font-semibold text-white">Sale</span>}
      <p className={`${was === null ? 'mt-2' : 'mt-1'} flex flex-wrap items-baseline gap-x-1 text-[#0f1111]`}>
        {was !== null && <span className="sr-only">{`Now ${amount(product.priceAmount)} ${product.priceAssetCode}`}</span>}
        <span aria-hidden={was !== null || undefined} className="flex items-baseline gap-1">
          <span className="text-2xl font-medium">{whole}</span>
          <span className="text-sm font-medium">.{fraction}</span>
          <span className="text-xs text-slate-500">{product.priceAssetCode}</span>
        </span>
        {was !== null && (
          <>
            <span className="sr-only">{`Was ${amount(was)} ${product.priceAssetCode}`}</span>
            <span aria-hidden="true" className="ml-1 text-xs text-slate-500 line-through">{amount(was)}</span>
          </>
        )}
      </p>
      {cart && <ApproximatePrice amount={product.priceAmount} assetCode={product.priceAssetCode} className="text-xs text-slate-600" />}
      {product.inventory === 0 ? (
        <span className="mt-1 text-sm text-[#b12704]">Currently unavailable</span>
      ) : product.inventory <= product.lowStockThreshold ? (
        <span className="mt-1 text-sm text-[#b12704]">Only {product.inventory} left in stock</span>
      ) : (
        <span className="mt-1 text-sm text-[#007600]">In stock</span>
      )}
      {cart && product.inventory > 0 && (
        <Button
          type="button"
          size="sm"
          className="mt-3 self-start"
          aria-label={`Add to cart: ${product.name}`}
          disabled={cart.busyId === product.id}
          onClick={() => { void cart.add(product.id); }}
        >
          Add to cart
        </Button>
      )}
      {cart?.error && cart.errorProductId === product.id && (
        <p role="alert" className="mt-1 text-xs text-[#b12704]">{cart.error}</p>
      )}
    </div>
  );
};
