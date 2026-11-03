export interface ProductDTO {
  id: string;
  name: string;
  description: string | null;
  priceAmount: number;
  priceAssetCode: string;
  imageUrl: string | null;
  inventory: number;
  lowStockThreshold: number;
}
