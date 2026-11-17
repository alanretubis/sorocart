import { Prisma } from '@prisma/client';
import { toMoney } from '@/lib/money';

export interface ProductRow { id: string; name: string; imageUrl: string | null; priceAmount: number; priceAssetCode: string; inventory: number }
export interface PricedLine {
  productId: string; name: string; imageUrl: string | null; unitPrice: Prisma.Decimal; assetCode: string;
  quantity: number; available: number; lineTotal: Prisma.Decimal;
}
export interface CartIssue { productId: string | null; code: 'missing' | 'out-of-stock' | 'insufficient-stock' | 'mixed-assets'; message: string }
export interface PricedCart { lines: PricedLine[]; total: Prisma.Decimal | null; assetCode: string | null; issues: CartIssue[] }

// Prices a cart from current product rows only. Nothing the browser sent is used.
export function priceCart(requested: { productId: string; quantity: number }[], products: ProductRow[]): PricedCart {
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: PricedLine[] = [];
  const issues: CartIssue[] = [];
  for (const { productId, quantity } of requested) {
    const product = byId.get(productId);
    if (!product) { issues.push({ productId, code: 'missing', message: 'This product is no longer available.' }); continue; }
    const unitPrice = toMoney(product.priceAmount);
    lines.push({
      productId, name: product.name, imageUrl: product.imageUrl, unitPrice, assetCode: product.priceAssetCode,
      quantity, available: product.inventory, lineTotal: unitPrice.times(quantity),
    });
    if (product.inventory <= 0) issues.push({ productId, code: 'out-of-stock', message: `${product.name} is out of stock.` });
    else if (quantity > product.inventory) issues.push({ productId, code: 'insufficient-stock', message: `Only ${product.inventory} of ${product.name} left.` });
  }
  const assets = new Set(lines.map((l) => l.assetCode));
  if (assets.size > 1) {
    issues.push({ productId: null, code: 'mixed-assets', message: 'Items priced in different currencies cannot be bought together.' });
    return { lines, total: null, assetCode: null, issues };
  }
  if (lines.length === 0) return { lines, total: null, assetCode: null, issues };
  return { lines, total: lines.reduce((sum, l) => sum.plus(l.lineTotal), new Prisma.Decimal(0)), assetCode: lines[0].assetCode, issues };
}
