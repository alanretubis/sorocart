'use client';

import React, { useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useCart } from '@/hooks/useCart';
import { useShopper } from '@/hooks/useShopper';
import { goTo } from '@/lib/navigate';
import { shopperCard } from '@/components/storefront/CartPanel';
import { GoogleSignInButton } from '@/components/storefront/GoogleSignInButton';
import type { CartIssue } from '@/lib/shopper/cartPricing';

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
  const [problem, setProblem] = useState<{ message: string; issues: CartIssue[]; cartChanged: boolean } | null>(null);

  if (!cartApi || shopper.status === 'loading' || !cartApi.cart) return <div role="status" className={shopperCard}>Loading...</div>;
  const cart = cartApi.cart;

  if (shopper.status === 'signedOut') {
    return (
      <section className={shopperCard} aria-labelledby="checkout-heading">
        <h1 id="checkout-heading" className="text-2xl font-semibold">Checkout</h1>
        <p className="mt-3">Sign in to check out.</p>
        <p className="mt-1 text-sm text-slate-600">We use your Google account so your cart follows you to any device.</p>
        <GoogleSignInButton busy={shopper.isSigningIn} onClick={() => { void shopper.signIn(); }} className="mt-4 w-full sm:w-auto" />
        {shopper.error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{shopper.error}</p>}
      </section>
    );
  }
  if (cart.lines.length === 0) {
    return (
      <section className={shopperCard} aria-labelledby="checkout-heading">
        <h1 id="checkout-heading" className="text-2xl font-semibold">Checkout</h1>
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
    const found = validate(value);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch('/api/shopper/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: publicKey, ...value }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 201 && typeof data.number === 'number') { goTo(`${base}/order/${data.number}`); return; }
      setProblem({
        message: typeof data.error === 'string' ? data.error : "We couldn't place your order. Please try again.",
        issues: Array.isArray(data.issues) ? data.issues : [],
        cartChanged: res.status === 409,
      });
      if (res.status === 409) void cartApi.refresh();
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

  return (
    <section className={shopperCard} aria-labelledby="checkout-heading">
      <h1 id="checkout-heading" className="text-2xl font-semibold">Checkout</h1>
      <ul className="mt-3 text-sm">
        {cart.lines.map((l) => <li key={l.productId} className="break-words">{`${l.quantity} × ${l.name} — ${l.lineTotal} ${l.assetCode}`}</li>)}
      </ul>
      {cart.total !== null && <p className="mt-2 text-lg font-semibold">{`Total: ${cart.total} ${cart.assetCode}`}</p>}
      <form onSubmit={(e) => { void submit(e); }} noValidate className="mt-4 flex flex-col gap-3">
        {field('name', 'Name', <Input {...common('name')} type="text" autoComplete="name" maxLength={100} />)}
        {field('email', 'Email', <Input {...common('email')} type="email" autoComplete="email" maxLength={254} />)}
        {field('phone', 'Phone', <Input {...common('phone')} type="tel" autoComplete="tel" maxLength={20} />)}
        {field('address', 'Delivery address', <Textarea {...common('address')} autoComplete="street-address" maxLength={500} rows={3} />)}
        {problem && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <p className="font-medium">{problem.message}</p>
            {problem.issues.length > 0 && <ul className="mt-1 list-disc pl-5">{problem.issues.map((i, n) => <li key={`${i.productId}-${n}`}>{i.message}</li>)}</ul>}
            {problem.cartChanged && <a href={`${base}/cart`} className="mt-2 inline-block font-medium underline">Review your cart</a>}
          </div>
        )}
        <Button type="submit" disabled={busy} className="self-start">{busy ? 'Placing order...' : 'Place order'}</Button>
      </form>
    </section>
  );
}
