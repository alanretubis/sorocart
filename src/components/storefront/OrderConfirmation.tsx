'use client';

import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useShopper } from '@/hooks/useShopper';
import { shopperCard } from '@/components/storefront/CartPanel';
import { PaymentPanel } from '@/components/storefront/PaymentPanel';
import { ShopperSignInOptions } from '@/components/storefront/ShopperSignInOptions';
import { OrderProgress } from '@/components/storefront/OrderProgress';
import { OrderIssuePanel } from '@/components/storefront/OrderIssuePanel';
import { LocationMap } from '@/components/map/LocationMap';
import type { OrderView } from '@/lib/shopper/checkout';
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';
import { storefrontPath } from '@/lib/stores/paths';

const subCard = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
type Status = 'PENDING' | 'FULFILLED' | 'CANCELLED';

export function OrderConfirmation({ handle, number }: { handle: string; number: string }) {
  const shopper = useShopper(handle);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'notFound' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const { recheck } = shopper;
  // The latest payment view from the panel, so the progress bar follows the payment as it lands.
  const [payment, setPayment] = useState<OrderPaymentView | null>(null);
  const [refresh, setRefresh] = useState(0);
  const base = storefrontPath(handle);

  useEffect(() => {
    if (shopper.status !== 'signedIn') return;
    let cancelled = false;
    setState('loading');
    (async () => {
      try {
        const res = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}?store=${encodeURIComponent(handle)}`);
        const data = await res.json();
        // The server answers a missing order and an ended session with the same 404, so ask which one it is.
        const session = res.status === 404 ? await recheck() : null;
        if (cancelled) return;
        if (res.ok && data.order) { setOrder(data.order); setState('ready'); }
        else setState(session === 'signedIn' ? 'notFound' : 'error');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => { cancelled = true; };
  }, [shopper.status, handle, number, attempt, recheck]);

  if (shopper.status === 'loading') return <div role="status" className={shopperCard}>Loading...</div>;
  if (shopper.status === 'signedOut') {
    return (
      <section className={shopperCard}>
        <h1 className="text-2xl font-semibold">Your order</h1>
        {shopper.expired
          ? <p role="alert" className="mt-3">Your session ended. Sign in again to see your order. If you already sent a payment, don&apos;t send it again.</p>
          : <p className="mt-3">Sign in to see your order.</p>}
        <ShopperSignInOptions handle={handle} emailEnabled={shopper.emailSignInEnabled} googleEnabled={shopper.googleSignInEnabled} busy={shopper.isSigningIn} onGoogleSignIn={() => { void shopper.signIn(); }} className="mt-4 w-full sm:w-auto" />
      </section>
    );
  }
  if (state === 'loading') return <div role="status" className={shopperCard}>Loading your order...</div>;
  if (state === 'error') {
    return (
      <section className={shopperCard}>
        <h1 className="text-2xl font-semibold">Your order</h1>
        <p role="alert" className="mt-3 text-sm font-medium text-red-700">Couldn&apos;t load your order.</p>
        <Button type="button" size="sm" className="mt-3" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
      </section>
    );
  }
  if (state === 'notFound' || !order) {
    return (
      <section className={shopperCard}>
        <h1 className="text-2xl font-semibold">Your order</h1>
        <p className="mt-3">We couldn&apos;t find that order.</p>
        <a href={base} className="mt-4 inline-block underline">Back to the store</a>
      </section>
    );
  }
  // Accepting a delivery also finishes the order, before this page has read it again.
  const status: Status = payment?.held?.state === 'RELEASED' || payment?.held?.state === 'SENDING_TO_STORE' ? 'FULFILLED' : order.status as Status;
  return (
    <section className={shopperCard} aria-labelledby="order-heading">
      <h1 id="order-heading" className="text-2xl font-semibold">{order.status === 'CANCELLED' ? `Order #${order.number}` : `Order #${order.number} placed`}</h1>
      <OrderProgress status={status} paymentStatus={payment?.paymentStatus ?? 'UNPAID'} payable={payment ? payment.payable : true} />
      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0">
          <PaymentPanel handle={handle} number={String(order.number)} orderStatus={status} onPayment={setPayment} refresh={refresh} onDenied={() => { void recheck(); }} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-labelledby="order-items-heading" className={subCard}>
            <h2 id="order-items-heading" className="text-lg font-semibold">Items</h2>
            <ul className="mt-2 divide-y divide-slate-200 text-sm">
              {order.items.map((i, n) => <li key={n} className="break-words py-2">{`${i.quantity} × ${i.name} — ${i.lineTotal} ${order.assetCode}`}</li>)}
            </ul>
            {order.discount && (
              <div className="mt-2 text-sm">
                <p className="break-words">{`Subtotal ${order.subtotal} ${order.assetCode}`}</p>
                <p className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 [overflow-wrap:anywhere]">{`Discount (${order.discount.code})`}</span><span className="break-words">{`−${order.discount.amount} ${order.assetCode}`}</span></p>
              </div>
            )}
            <p className="mt-2 break-words border-t border-slate-300 pt-3 text-lg font-semibold">{`Total: ${order.total} ${order.assetCode}`}</p>
          </section>
          <section aria-labelledby="order-delivery-heading" className={subCard}>
            <h2 id="order-delivery-heading" className="text-lg font-semibold">Delivery</h2>
            <dl className="mt-2 grid gap-1 text-sm">
              <dt className="font-medium">Name</dt><dd className="break-words">{order.name}</dd>
              <dt className="font-medium">Email</dt><dd className="break-words">{order.email}</dd>
              <dt className="font-medium">Phone</dt><dd className="break-words">{order.phone}</dd>
              <dt className="font-medium">Delivery address</dt><dd className="whitespace-pre-line break-words">{order.address}</dd>
            </dl>
            {order.location && <div className="mt-3"><LocationMap point={order.location} label="Delivery location" /></div>}
          </section>
        </div>
      </div>
      <div className="mt-4">
        <OrderIssuePanel handle={handle} number={String(order.number)} hasVerifiedRefunds={payment?.refunds ? payment.refunds.records.length > 0 : undefined}
          // A paid order's payment is not polled, so its refund records are re-read with each issue check.
          onThread={() => { if (payment?.paymentStatus === 'PAID') setRefresh((n) => n + 1); }} />
      </div>
      <a href={base} className="mt-4 inline-block underline">Back to the store</a>
    </section>
  );
}
