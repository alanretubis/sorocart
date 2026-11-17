'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { useShopper } from '@/hooks/useShopper';
import { useCart } from '@/hooks/useCart';

// Fixed colours: the page's theme text colour can be light while the button's own background is not.
const BUTTON_CLASS = 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900';

// Sign in or out as a shopper on this store. The name is Google's, shown as plain text.
export function ShopperSignIn({ publicKey }: { publicKey: string }) {
  const { status, account, error, signIn, signOut } = useShopper(publicKey);
  const cart = useCart();
  if (status === 'loading') return null;
  return (
    <div role="group" aria-label="Shopper account" className="mb-3 flex flex-wrap items-center justify-end gap-2 text-sm">
      {cart && <a href={`/store/${publicKey}/cart`} className="font-medium underline">{`Cart (${cart.itemCount})`}</a>}
      {status === 'signedIn' && account ? (
        <>
          <span className="min-w-0 max-w-full truncate">{`Signed in as ${account.name ?? account.email}`}</span>
          <Button type="button" variant="outline" size="sm" className={BUTTON_CLASS} onClick={() => { void signOut(); }}>Sign out</Button>
        </>
      ) : (
        <Button type="button" variant="outline" size="sm" className={BUTTON_CLASS} onClick={() => { void signIn(); }}>Sign in with Google</Button>
      )}
      {error && <p role="alert" className="w-full text-right text-xs font-medium">{error}</p>}
    </div>
  );
}
