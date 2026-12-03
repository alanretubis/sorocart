'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useCart } from '@/hooks/useCart';
import { useShopper } from '@/hooks/useShopper';
import { goTo } from '@/lib/navigate';
import { CartLoadError, CartLoadNotice, shopperCard } from '@/components/storefront/CartPanel';
import { GoogleSignInButton } from '@/components/storefront/GoogleSignInButton';
import type { CartIssue } from '@/lib/shopper/cartPricing';
import type { GeoPoint } from '@/lib/shopper/location';
import { DiscountField, type Applied } from '@/components/storefront/DiscountField';
import { LocationPicker } from '@/components/map/LocationPicker';

type Fields = { name: string; email: string; phone: string; address: string };

// The same rules the server applies, so most mistakes are caught before sending.
function validate(f: Fields): Partial<Record<keyof Fields, string>> {
  const errors: Partial<Record<keyof Fields, string>> = {};
  if (!f.name.trim()) errors.name = 'Enter your name.';
  else if (f.name.trim().length > 100) errors.name = 'Name is too long (100 characters at most).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) || f.email.trim().length > 254) errors.email = 'Enter a valid email address.';
  const phone = f.phone.trim();
  if (phone.length < 7 || phone.length > 20 || !/^[0-9+\-() ]+$/.test(phone) || phone.replace(/\D/g, '').length < 5) errors.phone = 'Enter a valid phone number.';
  if (f.address.trim().length < 5) errors.address = 'Enter your delivery address.';
  else if (f.address.trim().length > 500) errors.address = 'Address is too long (500 characters at most).';
  return errors;
}

export function CheckoutForm({ publicKey }: { publicKey: string }) {
  const cartApi = useCart();
  const shopper = useShopper(publicKey);
  const base = `/store/${publicKey}`;
  const [fields, setFields] = useState<Partial<Fields>>({});
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [busy, setBusy] = useState(false);
  // The optional delivery pin; the map loads only once the shopper opens it.
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  // The pin controls replace one another, so focus is moved to the one that takes over (never lost).
  const addPin = useRef<HTMLButtonElement>(null);
  const changePin = useRef<HTMLButtonElement>(null);
  const [focusNext, setFocusNext] = useState<'add' | 'change' | null>(null);
  useEffect(() => {
    if (!focusNext) return;
    (focusNext === 'add' ? addPin : changePin).current?.focus();
    setFocusNext(null);
  }, [focusNext]);
  const [problem, setProblem] = useState<{ message: string; issues: CartIssue[]; cartChanged: boolean } | null>(null);

  // A code is priced against one cart total; when the cart changes it no longer holds.
  const [applied, setApplied] = useState<Applied | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const cartTotal = cartApi?.cart?.total ?? null;
  useEffect(() => {
    if (applied && cartTotal !== applied.subtotal) {
      setApplied(null);
      setNotice('Your cart changed. Apply your code again.');
    }
  }, [applied, cartTotal]);

  if (!cartApi || shopper.status === 'loading') return <div role="status" className={shopperCard}>Loading...</div>;

  if (shopper.status === 'signedOut') {
    return (
      <section className={shopperCard} aria-labelledby="checkout-heading">
        <h1 id="checkout-heading" className="text-2xl font-semibold">Checkout</h1>
        {shopper.expired && <p role="alert" className="mt-3 text-sm font-medium text-red-700">Your session ended, so no order was placed. Sign in again, then enter your details. Your cart is saved.</p>}
        <p className="mt-3">Sign in to check out.</p>
        <p className="mt-1 text-sm text-slate-600">We use your Google account so your cart follows you to any device.</p>
        <GoogleSignInButton busy={shopper.isSigningIn} onClick={() => { void shopper.signIn(); }} className="mt-4 w-full sm:w-auto" />
        {shopper.error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{shopper.error}</p>}
      </section>
    );
  }
  const { cart } = cartApi;
  if (!cart && cartApi.loadFailed) return <CartLoadError title="Checkout" onRetry={cartApi.refresh} />;
  if (!cart) return <div role="status" className={shopperCard}>Loading...</div>;
  const loadNotice = cartApi.loadFailed && <CartLoadNotice stale onRetry={cartApi.refresh} />;
  if (cart.lines.length === 0) {
    return (
      <section className={shopperCard} aria-labelledby="checkout-heading">
        <h1 id="checkout-heading" className="text-2xl font-semibold">Checkout</h1>
        {loadNotice}
        <p className="mt-3">Your cart is empty.</p>
        <a href={base} className={cn(buttonVariants({ variant: 'outline' }), 'mt-4 inline-flex')}>Continue shopping</a>
      </section>
    );
  }

  const value: Fields = {
    name: fields.name ?? shopper.account?.name ?? '',
    email: fields.email ?? shopper.account?.email ?? '',
    phone: fields.phone ?? '',
    address: fields.address ?? '',
  };
  const set = (key: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setFields((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || cartApi.loadFailed) return;
    const found = validate(value);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch('/api/shopper/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: publicKey, ...value, location, ...(applied ? { discountCode: applied.code } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 201 && typeof data.number === 'number') { goTo(`${base}/order/${data.number}`); return; }
      // The session ended: once confirmed, the sign-in view replaces the form.
      if (res.status === 401) await shopper.recheck();
      // A refused code is not a cart change: drop it, say why, and keep everything the shopper typed.
      const refusedCode = res.status === 409 && typeof data.discount === 'string';
      if (refusedCode) { setApplied(null); setNotice(null); }
      setProblem({
        message: typeof data.error === 'string' ? data.error : "We couldn't place your order. Please try again.",
        issues: Array.isArray(data.issues) ? data.issues : [],
        cartChanged: res.status === 409 && !refusedCode,
      });
      // Either way the cart may have changed under the shopper, so show the current total.
      if (res.status === 409) await cartApi.refresh();
    } catch {
      setProblem({ message: "We couldn't place your order. Please try again.", issues: [], cartChanged: false });
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof Fields, label: string, input: React.ReactNode) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`checkout-${key}`}>{label}</Label>
      {input}
      {errors[key] && <p id={`checkout-${key}-error`} className="text-sm font-medium text-red-700">{errors[key]}</p>}
    </div>
  );
  const common = (key: keyof Fields) => ({
    id: `checkout-${key}`, value: value[key], onChange: set(key),
    'aria-invalid': errors[key] ? true : undefined, 'aria-describedby': errors[key] ? `checkout-${key}-error` : undefined,
  });

  const link = 'font-medium underline underline-offset-2';
  const pin = (
    <div className="flex flex-col gap-2">
      {mapOpen ? (
        <>
          <LocationPicker value={location} onChange={setLocation} autoFocus />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            {location && <span className="font-medium text-green-800">✓ Pin added</span>}
            <Button type="button" size="sm" onClick={() => { setMapOpen(false); setFocusNext(location ? 'change' : 'add'); }}>{location ? 'Done' : 'Cancel'}</Button>
            {location && <button type="button" className={link} onClick={() => { setLocation(null); setMapOpen(false); setFocusNext('add'); }}>Remove</button>}
          </div>
        </>
      ) : location ? (
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="font-medium text-green-800">✓ Pin added</span>
          <span aria-hidden="true">·</span>
          <button ref={changePin} type="button" className={link} onClick={() => setMapOpen(true)}>Change</button>
          <span aria-hidden="true">·</span>
          <button type="button" className={link} onClick={() => { setLocation(null); setFocusNext('add'); }}>Remove</button>
        </p>
      ) : (
        <div className="flex flex-col items-start gap-1">
          <Button ref={addPin} type="button" variant="outline" size="sm" aria-label="Add a map pin (optional)" onClick={() => setMapOpen(true)}>
            <span aria-hidden="true">📍</span> Add a map pin (optional)
          </Button>
          <p className="text-sm text-slate-600">Helps the store find you.</p>
        </div>
      )}
    </div>
  );

  return (
    <section className={shopperCard} aria-labelledby="checkout-heading">
      <h1 id="checkout-heading" className="text-2xl font-semibold">Checkout</h1>
      {loadNotice}
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <aside aria-labelledby="checkout-summary-heading" className="order-first min-w-0 self-start rounded-lg border border-slate-200 bg-slate-50 p-4 md:order-last">
          <h2 id="checkout-summary-heading" className="text-lg font-semibold">Your order</h2>
          <ul className="mt-2 divide-y divide-slate-200 text-sm">
            {cart.lines.map((l) => <li key={l.productId} className="break-words py-2">{`${l.quantity} × ${l.name} — ${l.lineTotal} ${l.assetCode}`}</li>)}
          </ul>
          {applied && <p className="mt-2 break-words text-sm">{`Subtotal ${applied.subtotal} ${applied.assetCode}`}</p>}
          <DiscountField publicKey={publicKey} applied={applied} onChange={(a) => { setApplied(a); setNotice(null); }} />
          {notice && <p role="status" className="mt-2 break-words text-sm font-medium text-amber-800">{notice}</p>}
          {cart.total !== null && <p className="mt-2 break-words border-t border-slate-300 pt-3 text-lg font-semibold">{`Total: ${applied ? applied.total : cart.total} ${cart.assetCode}`}</p>}
          <p className="mt-3 text-xs text-slate-600">Problems with an order? You can raise them from your order page.</p>
        </aside>
        <form onSubmit={(e) => { void submit(e); }} noValidate className="flex min-w-0 flex-col gap-3">
          {field('name', 'Name', <Input {...common('name')} type="text" autoComplete="name" maxLength={100} />)}
          {field('email', 'Email', <Input {...common('email')} type="email" autoComplete="email" maxLength={254} />)}
          {field('phone', 'Phone', <Input {...common('phone')} type="tel" autoComplete="tel" maxLength={20} />)}
          {field('address', 'Delivery address', <Textarea {...common('address')} autoComplete="street-address" maxLength={500} rows={3} />)}
          {pin}
          {problem && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <p className="font-medium">{problem.message}</p>
              {problem.issues.length > 0 && <ul className="mt-1 list-disc pl-5">{problem.issues.map((i, n) => <li key={`${i.productId}-${n}`}>{i.message}</li>)}</ul>}
              {problem.cartChanged && <a href={`${base}/cart`} className="mt-2 inline-block font-medium underline">Review your cart</a>}
            </div>
          )}
          <Button type="submit" disabled={busy || cartApi.loadFailed} className="w-full sm:w-auto sm:self-start">{busy ? 'Placing order...' : 'Place order'}</Button>
        </form>
      </div>
    </section>
  );
}
