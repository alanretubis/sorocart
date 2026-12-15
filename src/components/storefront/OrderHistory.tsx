'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { ShopperSignInOptions } from '@/components/storefront/ShopperSignInOptions';
import { shopperCard } from '@/components/storefront/CartPanel';
import { DeleteAccount } from '@/components/site/DeleteAccount';
import { LegalLinks } from '@/components/site/LegalPage';
import { useShopper } from '@/hooks/useShopper';
import { cn } from '@/lib/utils';
import { orderLabel, type OrderFilter, type OrderSummary } from '@/lib/shopper/orderStatus';
import { refundLabels } from '@/lib/refunds/types';
import { storefrontPath } from '@/lib/stores/paths';

const subCard = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
const FILTERS: { key: OrderFilter | 'ALL'; name: string }[] = [
  { key: 'ALL', name: 'All' },
  { key: 'TO_PAY', name: 'To pay' },
  { key: 'IN_PROGRESS', name: 'In progress' },
  { key: 'COMPLETED', name: 'Completed' },
  { key: 'CANCELLED', name: 'Cancelled' },
];
// Fixed colours with enough contrast on any store theme, since the card itself is always light.
const PILL: Record<OrderFilter, string> = {
  TO_PAY: 'border-amber-300 bg-amber-50 text-amber-900',
  IN_PROGRESS: 'border-sky-300 bg-sky-50 text-sky-900',
  COMPLETED: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  CANCELLED: 'border-slate-300 bg-white text-slate-700',
};

// "2 × Mango jam, 1 × Bread", then "and N more" after the first two lines.
export function itemSummary(items: { name: string; quantity: number }[]): string {
  const shown = items.slice(0, 2).map((i) => `${i.quantity} × ${i.name}`).join(', ');
  return items.length > 2 ? `${shown} and ${items.length - 2} more` : shown;
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready'; orders: OrderSummary[]; truncated: boolean };

// The signed-in shopper's orders in this store, to track them and to pay one still owed.
export function OrderHistory({ handle }: { handle: string }) {
  const shopper = useShopper(handle);
  const { recheck } = shopper;
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [filter, setFilter] = useState<OrderFilter | 'ALL'>('ALL');
  const [attempt, setAttempt] = useState(0);
  const base = storefrontPath(handle);

  useEffect(() => {
    if (shopper.status !== 'signedIn') return;
    let cancelled = false;
    setLoad({ state: 'loading' });
    (async () => {
      try {
        const res = await fetch(`/api/shopper/orders?store=${encodeURIComponent(handle)}`);
        const data = await res.json();
        if (res.status === 401) await recheck();
        if (cancelled) return;
        if (res.ok && Array.isArray(data.orders)) setLoad({ state: 'ready', orders: data.orders, truncated: !!data.truncated });
        else setLoad({ state: 'error' });
      } catch {
        if (!cancelled) setLoad({ state: 'error' });
      }
    })();
    return () => { cancelled = true; };
  }, [shopper.status, handle, attempt, recheck]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const heading = <h1 id="orders-heading" className="text-2xl font-semibold">My orders</h1>;

  if (shopper.status === 'loading') return <div role="status" className={shopperCard}>Loading...</div>;
  if (shopper.status === 'signedOut') {
    return (
      <section className={shopperCard} aria-labelledby="orders-heading">
        {heading}
        {shopper.expired
          ? <p role="alert" className="mt-3">Your session ended. Sign in again to see your orders.</p>
          : <p className="mt-3">Sign in to see your orders.</p>}
        <ShopperSignInOptions handle={handle} emailEnabled={shopper.emailSignInEnabled} googleEnabled={shopper.googleSignInEnabled} busy={shopper.isSigningIn} onGoogleSignIn={() => { void shopper.signIn(); }} className="mt-4 w-full sm:w-auto" />
      </section>
    );
  }

  let body: React.ReactNode;
  if (load.state === 'loading') body = <p role="status" className="mt-3">Loading your orders...</p>;
  else if (load.state === 'error') {
    body = (
      <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
        <span>Couldn&apos;t load your orders.</span>
        <Button type="button" size="sm" variant="outline" className="border-red-300 bg-white text-red-700 hover:bg-red-50 hover:text-red-700" onClick={retry}>Try again</Button>
      </div>
    );
  } else if (load.orders.length === 0) {
    body = (
      <>
        <p className="mt-3">You haven&apos;t placed any orders here yet.</p>
        <a href={base} className={cn(buttonVariants({ variant: 'outline' }), 'mt-4 inline-flex')}>Back to the store</a>
      </>
    );
  } else {
    const labelled = load.orders.map((o) => ({ order: o, ...orderLabel(o) }));
    const count = (key: OrderFilter | 'ALL') => (key === 'ALL' ? labelled.length : labelled.filter((o) => o.filter === key).length);
    const shown = filter === 'ALL' ? labelled : labelled.filter((o) => o.filter === filter);
    body = (
      <>
        <div role="group" aria-label="Filter orders" className="mt-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f.key}
              type="button"
              size="sm"
              variant={filter === f.key ? 'default' : 'outline'}
              aria-pressed={filter === f.key}
              className={filter === f.key ? undefined : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900'}
              onClick={() => setFilter(f.key)}
            >
              {`${f.name} (${count(f.key)})`}
            </Button>
          ))}
        </div>
        {load.truncated && <p className="mt-3 text-sm text-slate-600">Showing your newest 100 orders.</p>}
        {shown.length === 0 ? (
          <p className="mt-4">No orders here.</p>
        ) : (
          <ul aria-label="Your orders" className="mt-4 flex flex-col gap-3">
            {shown.map(({ order: o, label, filter: f, canPay }) => (
              <li key={o.number} className={cn(subCard, 'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between')}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="text-base font-semibold">{`Order #${o.number}`}</h2>
                    <span className="text-sm text-slate-600">{formatDate(o.createdAt)}</span>
                    <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', PILL[f])}>{label}</span>
                    {o.issueBadge && <span className="rounded-full border border-violet-300 bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-900">{o.issueBadge}</span>}
                  </div>
                  <p className="mt-1 break-words text-sm">{itemSummary(o.items)}</p>
                  {o.paidTwice && <p className="mt-1 text-sm font-medium text-red-700">Paid twice — contact the store</p>}
                  {refundLabels(o.refunds).map((label) => <p key={label} className="mt-1 text-sm font-medium text-slate-700">{label}</p>)}
                </div>
                <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <span className="font-semibold">{`${o.total} ${o.assetCode}`}</span>
                  {canPay ? (
                    <a href={`${base}/order/${o.number}`} aria-label={`Pay now for order #${o.number}`} className={cn(buttonVariants({ size: 'sm' }), 'inline-flex')}>Pay now</a>
                  ) : (
                    <a href={`${base}/order/${o.number}`} aria-label={`View order #${o.number}`} className="text-sm font-medium underline">View order ›</a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <section className={shopperCard} aria-labelledby="orders-heading">
      {heading}
      {body}
      <section aria-labelledby="account-heading" className="mt-8 grid gap-3 border-t border-slate-200 pt-4">
        <h2 id="account-heading" className="text-base font-semibold">Your account in this store</h2>
        <DeleteAccount
          request={(confirm) => fetch('/api/shopper/account', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: handle, ...confirm }) })}
          onDeleted={shopper.ended}
        >
          <p>This deletes your account and cart in this store. <strong>It cannot be undone.</strong></p>
          <p>The store keeps a record of your finished orders, without your name, email, phone number or address.</p>
        </DeleteAccount>
        <LegalLinks className="text-sm text-slate-600" />
      </section>
    </section>
  );
}
