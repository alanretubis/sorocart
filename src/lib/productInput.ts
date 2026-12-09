import { ApiError } from '@/lib/auth/http';
import { safeImageSrc } from '@/lib/storeContent';
import { CATEGORY_MAX } from '@/lib/productCollections';

interface ProductFields {
  name?: string; description?: string | null; priceAmount?: number; priceAssetCode?: string;
  imageUrl?: string | null; inventory?: number; lowStockThreshold?: number;
  category?: string | null; featured?: boolean; compareAtPrice?: number | null;
}


// A compare-at amount is a display-only "was" price and must exceed the selling price.
export function assertCompareAtPair(priceAmount: number, compareAtPrice: number | null | undefined): void {
  if (compareAtPrice != null && !(compareAtPrice > priceAmount)) throw new ApiError(400, 'compareAtPrice must be greater than priceAmount');
}

export function productInput(body: Record<string, unknown>, creating = false): ProductFields {
  const data: ProductFields = {};
  if (creating || body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 200) throw new ApiError(400, 'Name is required (maximum 200 characters)');
    data.name = body.name.trim();
  }
  if (creating || body.priceAmount !== undefined) {
    if (typeof body.priceAmount !== 'number' || !Number.isFinite(body.priceAmount) || body.priceAmount <= 0) throw new ApiError(400, 'priceAmount must be a positive number');
    data.priceAmount = body.priceAmount;
  }
  for (const field of ['inventory', 'lowStockThreshold'] as const) {
    const value = body[field];
    if (value === undefined || (creating && value === null)) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2147483647) throw new ApiError(400, `${field} must be a non-negative integer`);
    data[field] = value;
  }
  if (body.description !== undefined) {
    if (body.description !== null && (typeof body.description !== 'string' || body.description.length > 5000)) throw new ApiError(400, 'Invalid description');
    data.description = body.description as string | null;
  }
  if (body.priceAssetCode !== undefined && body.priceAssetCode !== null) {
    if (typeof body.priceAssetCode !== 'string' || !/^[a-zA-Z0-9]{1,12}$/.test(body.priceAssetCode)) throw new ApiError(400, 'Invalid asset code');
    data.priceAssetCode = body.priceAssetCode;
  }
  if (body.imageUrl !== undefined) {
    if (body.imageUrl !== null && body.imageUrl !== '' && (typeof body.imageUrl !== 'string' || !safeImageSrc(body.imageUrl))) throw new ApiError(400, 'Invalid image address');
    data.imageUrl = body.imageUrl as string | null;
  }
  if (body.category !== undefined) {
    if (body.category !== null && typeof body.category !== 'string') throw new ApiError(400, 'Invalid category');
    const category = body.category?.trim() ?? '';
    if (category.length > CATEGORY_MAX) throw new ApiError(400, `Category must be at most ${CATEGORY_MAX} characters`);
    data.category = category || null;
  }
  if (body.featured !== undefined) {
    if (typeof body.featured !== 'boolean') throw new ApiError(400, 'featured must be true or false');
    data.featured = body.featured;
  }
  if (body.compareAtPrice !== undefined) {
    if (body.compareAtPrice !== null && (typeof body.compareAtPrice !== 'number' || !Number.isFinite(body.compareAtPrice) || body.compareAtPrice <= 0)) throw new ApiError(400, 'compareAtPrice must be a positive number');
    data.compareAtPrice = body.compareAtPrice as number | null;
  }
  if (creating) assertCompareAtPair(data.priceAmount!, data.compareAtPrice);
  return data;
}
