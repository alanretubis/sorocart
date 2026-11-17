'use client';

import React, { useEffect, useState } from 'react';
import { useShopper } from '@/hooks/useShopper';
import { shopperCard } from '@/components/storefront/CartPanel';
import { PaymentPanel } from '@/components/storefront/PaymentPanel';
import { GoogleSignInButton } from '@/components/storefront/GoogleSignInButton';
import type { OrderView } from '@/lib/shopper/checkout';

export function OrderConfirmation({ publicKey, number }: { publicKey: string; number: string }) {
  const shopper = useShopper(publicKey);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'notFound'>('loading');
  const base = `/store/${publicKey}`;

  useEffect(() => {
    if (shopper.status !== 'signedIn') return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}?store=${encodeURIComponent(publicKey)}`);
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.order) { setOrder(data.order); setState('ready'); } else setState('notFound');
      } catch {
        if (!cancelled) setState('notFound');
      }
    })();
    return () => { cancelled = true; };
  }, [shopper.status, publicKey, number]);

  if (shopper.status === 'loading') return <div role="status" className={shopperCard}>Loading...</div>;
  if (shopper.status === 'signedOut') {
    return (
      <section className={shopperCard}>
        <h1 className="text-2xl font-semibold">Your order</h1>
        <p className="mt-3">Sign in to see your order.</p>
        <GoogleSignInButton busy={shopper.isSigningIn} onClick={() => { void shopper.signIn(); }} className="mt-4 w-full sm:w-auto" />
      </section>
    );
  }
  if (state === 'loading') return <div role="status" className={shopperCard}>Loading your order...</div>;
  if (state === 'notFound' || !order) {
    return (
      <section className={shopperCard}>
        <h1 className="text-2xl font-semibold">Your order</h1>
        <p className="mt-3">We couldn&apos;t find that order.</p>
        <a href={base} className="mt-4 inline-block underline">Back to the store</a>
      </section>
    );
  }
  const status = order.status.charAt(0) + order.status.slice(1).toLowerCase();
  return (
    <section className={shopperCard} aria-labelledby="order-heading">
      <h1 id="order-heading" className="text-2xl font-semibold">{`Order #${order.number} placed`}</h1>
      <p className="mt-2">{`Status: ${status}`}</p>
      <ul className="mt-3 text-sm">
        {order.items.map((i, n) => <li key={n} className="break-words">{`${i.quantity} × ${i.name} — ${i.lineTotal} ${order.assetCode}`}</li>)}
      </ul>
      <p className="mt-2 text-lg font-semibold">{`Total: ${order.total} ${order.assetCode}`}</p>
      <dl className="mt-4 grid gap-1 text-sm">
        <dt className="font-medium">Name</dt><dd className="break-words">{order.name}</dd>
        <dt className="font-medium">Email</dt><dd className="break-words">{order.email}</dd>
        <dt className="font-medium">Phone</dt><dd className="break-words">{order.phone}</dd>
        <dt className="font-medium">Delivery address</dt><dd className="whitespace-pre-line break-words">{order.address}</dd>
      </dl>
      <PaymentPanel publicKey={publicKey} number={String(order.number)} orderStatus={order.status} />
      <a href={base} className="mt-4 inline-block underline">Back to the store</a>
    </section>
  );
}
