import type { Product } from '@prisma/client';
import type { ProductDTO } from '@/types/product';

export function toProductDTO(product: Product): ProductDTO {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    priceAmount: product.priceAmount,
    priceAssetCode: product.priceAssetCode,
    imageUrl: product.imageUrl,
    inventory: product.inventory,
    lowStockThreshold: product.lowStockThreshold,
    category: product.category,
    featured: product.featured,
    compareAtPrice: product.compareAtPrice,
    createdAt: product.createdAt.toISOString(),
  };
}
