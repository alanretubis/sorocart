'use client';

import { ApproximatePrice } from '@/components/storefront/ApproximatePrice';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DiscountField, type Applied } from '@/components/storefront/DiscountField';
import type { CartView } from '@/lib/shopper/cart';

export function CheckoutSummary({ handle, cart, applied, notice, onDiscountChange }: {
  handle: string;
  cart: CartView;
  applied: Applied | null;
  notice: string | null;
  onDiscountChange: (discount: Applied | null) => void;
}) {
  const itemsId = useId();
  const [showItems, setShowItems] = useState(false);
  return (
    <aside aria-labelledby="checkout-summary-heading" className="order-first min-w-0 self-start rounded-lg border border-slate-200 bg-slate-50 p-4 md:order-last">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="checkout-summary-heading" className="text-lg font-semibold">Your order</h2>
        {cart.total !== null && <p className="break-words text-lg font-semibold">{`Total: ${applied ? applied.total : cart.total} ${cart.assetCode}`}</p>}
      </div>
      {cart.total !== null && cart.assetCode && <ApproximatePrice amount={applied ? applied.total : cart.total} assetCode={cart.assetCode} className="text-sm text-slate-600" />}
      <Button type="button" variant="outline" className="mt-2 h-12 md:hidden" aria-controls={itemsId} aria-expanded={showItems} onClick={() => setShowItems(!showItems)}>
        {showItems ? 'Hide order items' : `Show order items (${cart.itemCount})`}
      </Button>
      <ul id={itemsId} className={`mt-2 divide-y divide-slate-200 text-sm ${showItems ? '' : 'hidden md:block'}`}>
        {cart.lines.map((line) => <li key={line.productId} className="break-words py-2">{`${line.quantity} × ${line.name} — ${line.lineTotal} ${line.assetCode}`}</li>)}
      </ul>
      {applied && <p className="mt-2 break-words text-sm">{`Subtotal ${applied.subtotal} ${applied.assetCode}`}</p>}
      <DiscountField handle={handle} applied={applied} onChange={onDiscountChange} />
      {notice && <p role="status" className="mt-2 break-words text-sm font-medium text-amber-800">{notice}</p>}
      <p className="mt-3 text-xs text-slate-600">Problems with an order? You can raise them from your order page.</p>
    </aside>
  );
}
