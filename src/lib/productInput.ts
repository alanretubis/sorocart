import { ApiError } from '@/lib/auth/http';
import { safeImageSrc } from '@/lib/storeContent';

interface ProductFields {
  name?: string; description?: string | null; priceAmount?: number; priceAssetCode?: string;
  imageUrl?: string | null; inventory?: number; lowStockThreshold?: number;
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
  return data;
}
