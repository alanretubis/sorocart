import React from 'react';
import { ProductDTO } from '@/types/product';

export const ProductCard = ({ product }: { product: ProductDTO }) => {
  const [whole, fraction = '00'] = product.priceAmount
    .toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 7, useGrouping: false })
    .split('.');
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
      <p className="mt-2 flex items-baseline gap-1 text-[#0f1111]">
        <span className="text-2xl font-medium">{whole}</span>
        <span className="text-sm font-medium">.{fraction}</span>
        <span className="text-xs text-slate-500">{product.priceAssetCode}</span>
      </p>
      {product.inventory === 0 ? (
        <span className="mt-1 text-sm text-[#b12704]">Currently unavailable</span>
      ) : product.inventory <= product.lowStockThreshold ? (
        <span className="mt-1 text-sm text-[#b12704]">Only {product.inventory} left in stock</span>
      ) : (
        <span className="mt-1 text-sm text-[#007600]">In stock</span>
      )}
    </div>
  );
};
