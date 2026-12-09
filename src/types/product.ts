export interface ProductDTO {
  id: string;
  name: string;
  description: string | null;
  priceAmount: number;
  priceAssetCode: string;
  imageUrl: string | null;
  inventory: number;
  lowStockThreshold: number;
  // Merchandising fields are optional so older callers, templates and samples can omit them.
  category?: string | null;
  featured?: boolean;
  compareAtPrice?: number | null;
  // Read-only ISO timestamp used for newest-first sorting.
  createdAt?: string;
}

// Input accepted when creating a product; server-assigned fields are excluded.
export type ProductInput = Omit<ProductDTO, 'id' | 'createdAt'>;
