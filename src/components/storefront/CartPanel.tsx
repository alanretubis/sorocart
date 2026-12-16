'use client';

import { ApproximatePrice } from '@/components/storefront/ApproximatePrice';
import React, { useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useCart } from '@/hooks/useCart';
import { storefrontPath } from '@/lib/stores/paths';

// A white card, so its text and fields read the same whatever the store's colour theme is.
export const shopperCard = 'rounded-lg border border-slate-200 bg-white p-4 text-slate-900 shadow-sm md:p-6';

export function CartLoadNotice({ onRetry, stale = false }: { onRetry: () => Promise<void>; stale?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-3">
      <p role="alert" className="text-sm font-medium text-red-700">
        {busy ? '' : stale ? "Couldn't refresh your cart. The items and total shown may be out of date." : "Couldn't load your cart."}
      </p>
      <Button type="button" size="sm" className="mt-2" disabled={busy} aria-busy={busy || undefined} onClick={() => { setBusy(true); void onRetry().finally(() => setBusy(false)); }}>{busy ? 'Loading…' : 'Try again'}</Button>
    </div>
  );
}

export function CartLoadError({ onRetry, title = 'Your cart' }: { onRetry: () => Promise<void>; title?: string }) {
  return (
    <section className={shopperCard} aria-labelledby="cart-error-heading">
      <h1 id="cart-error-heading" className="text-2xl font-semibold">{title}</h1>
      <CartLoadNotice onRetry={onRetry} />
    </section>
  );
}

export function CartPanel({ handle }: { handle: string }) {
  const cartApi = useCart();
  const base = storefrontPath(handle);
  if (!cartApi) return null;
  const { cart, setQuantity, busyId, error, errorProductId } = cartApi;

  if (!cart && cartApi.loadFailed) return <CartLoadError onRetry={cartApi.refresh} />;
  if (!cart) return <div role="status" className={shopperCard}>Loading your cart...</div>;
  // Issues with no line to attach to: cart-wide ones and products deleted since they were added.
  const lineIds = new Set(cart.lines.map((l) => l.productId));
  const detached = cart.issues.filter((i) => i.productId === null || !lineIds.has(i.productId));
  const loadNotice = cartApi.loadFailed && <CartLoadNotice stale onRetry={cartApi.refresh} />;
  if (cart.lines.length === 0 && detached.length === 0) {
    return (
      <section className={shopperCard} aria-labelledby="cart-heading">
        <h1 id="cart-heading" className="text-2xl font-semibold">Your cart</h1>
        {loadNotice}
        <p className="mt-3">Your cart is empty.</p>
        <a href={base} className={cn(buttonVariants({ variant: 'outline' }), 'mt-4 inline-flex')}>Continue shopping</a>
      </section>
    );
  }
  const canCheckOut = cart.issues.length === 0 && cart.total !== null;

  return (
    <section className={shopperCard} aria-labelledby="cart-heading">
      <h1 id="cart-heading" className="text-2xl font-semibold">Your cart</h1>
      {loadNotice}
      <ul className="mt-4 divide-y divide-slate-200">
        {cart.lines.map((line) => {
          const issue = cart.issues.find((i) => i.productId === line.productId);
          const busy = busyId === line.productId;
          return (
            <li key={line.productId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="break-words font-medium">{line.name}</p>
                <p className="text-sm text-slate-600">{`${line.unitPrice} ${line.assetCode} each`}</p>
                {issue && <p role="alert" className="mt-1 text-sm font-medium text-red-700">{issue.message}</p>}
                {error && errorProductId === line.productId && <p role="alert" className="mt-1 text-sm font-medium text-red-700">{error}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`Decrease quantity of ${line.name}`} onClick={() => { void setQuantity(line.productId, line.quantity - 1); }}>−</Button>
                <span aria-live="polite" className="min-w-[2ch] text-center" aria-label={`Quantity of ${line.name}`}>{line.quantity}</span>
                <Button type="button" variant="outline" size="sm" disabled={busy || line.quantity >= line.available} aria-label={`Increase quantity of ${line.name}`} onClick={() => { void setQuantity(line.productId, line.quantity + 1); }}>+</Button>
                <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`Remove ${line.name}`} onClick={() => { void setQuantity(line.productId, 0); }}>Remove</Button>
                <span className="w-28 text-right font-medium">{`${line.lineTotal} ${line.assetCode}`}</span>
              </div>
            </li>
          );
        })}
      </ul>
      {detached.map((i, n) => <p key={`${i.code}-${i.productId}-${n}`} role="alert" className="mt-3 text-sm font-medium text-red-700">{i.message}</p>)}
      {cart.total !== null && <p className="mt-4 text-lg font-semibold">{`Total: ${cart.total} ${cart.assetCode}`}</p>}
      {cart.total !== null && cart.assetCode && <ApproximatePrice amount={cart.total} assetCode={cart.assetCode} className="text-sm text-slate-600" />}
      {canCheckOut ? (
        <a href={`${base}/checkout`} className={cn(buttonVariants(), 'mt-4 inline-flex')}>Proceed to checkout</a>
      ) : (
        <p className="mt-4 text-sm text-slate-700">Fix the items above to continue.</p>
      )}
      <a href={base} className="mt-4 block text-sm underline">Continue shopping</a>
    </section>
  );
}
