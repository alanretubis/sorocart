'use client';

import React from 'react';
import { ArrowRightOnRectangleIcon, ClipboardDocumentListIcon, ShoppingCartIcon } from '@heroicons/react/24/outline';
import { Button, buttonVariants } from '@/components/ui/button';
import { ShopperSignInOptions } from '@/components/storefront/ShopperSignInOptions';
import { cn } from '@/lib/utils';
import { useShopper } from '@/hooks/useShopper';
import { useCart } from '@/hooks/useCart';
import { useShopperIssueAlert } from '@/hooks/useShopperIssueAlert';
import { storefrontPath } from '@/lib/stores/paths';

// Fixed colours, like the Google button: the page's theme text colour can be light while these backgrounds are not.
// A store reply or proposal waiting on the shopper: a dot for the eye; the words go in the link's name.
const DOT = 'h-2 w-2 shrink-0 rounded-full bg-red-600';
const LIGHT = 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900';

// Sign in or out as a shopper on this store, with links to their orders and the cart. The name is Google's, shown as plain text.
export function ShopperSignIn({ handle }: { handle: string }) {
  const { status, account, emailSignInEnabled, googleSignInEnabled, error, errorAction, isSigningIn, isSigningOut, signIn, signOut } = useShopper(handle);
  const cart = useCart();
  const issueAlert = useShopperIssueAlert(handle, status === 'signedIn' && !!account);
  if (status === 'loading') return null;
  const label = account ? account.name ?? account.email : '';
  const initial = Array.from(label)[0]?.toUpperCase() ?? '';
  return (
    <div role="group" aria-label="Shopper account" className="mb-3 flex flex-col items-end gap-2 text-sm">
      <div className="flex w-full flex-wrap items-center justify-end gap-2">
        {status === 'signedIn' && account && (
          <a href={storefrontPath(handle, 'orders')} className={cn(buttonVariants({ variant: 'outline' }), LIGHT, 'gap-2 font-medium')}>
            <ClipboardDocumentListIcon aria-hidden="true" className="h-4 w-4" />
            My orders
            {issueAlert && <><span data-testid="issue-dot" aria-hidden="true" className={DOT} /><span className="sr-only"> (new reply)</span></>}
          </a>
        )}
        {cart && (
          <a href={storefrontPath(handle, 'cart')} className={cn(buttonVariants({ variant: 'outline' }), LIGHT, 'gap-2 font-medium')}>
            <ShoppingCartIcon aria-hidden="true" className="h-4 w-4" />
            Cart
            {/* The badge is for the eye; the count is read as "(n)" so the name stays "Cart (n)". */}
            {cart.itemCount > 0 && (
              <span data-testid="cart-badge" aria-hidden="true" className="min-w-[1.25rem] rounded-full bg-slate-800 px-1.5 py-0.5 text-center text-xs font-semibold leading-none text-white">{cart.itemCount}</span>
            )}
            <span className="sr-only">{` (${cart.itemCount})`}</span>
          </a>
        )}
        {status === 'signedIn' && account ? (
          <>
            <span className="flex min-w-0 max-w-full items-center gap-2">
              <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">{initial}</span>
              <span className="min-w-0 truncate">{`Signed in as ${label}`}</span>
            </span>
            <Button type="button" variant="outline" className={cn(LIGHT, 'gap-2 font-medium disabled:opacity-100 disabled:text-slate-700')} disabled={isSigningOut} aria-busy={isSigningOut || undefined} onClick={() => { void signOut(); }}>
              <ArrowRightOnRectangleIcon aria-hidden="true" className="h-4 w-4" />
              {isSigningOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </>
        ) : (
          <ShopperSignInOptions handle={handle} emailEnabled={emailSignInEnabled} googleEnabled={googleSignInEnabled} busy={isSigningIn} onGoogleSignIn={() => { void signIn(); }} className="w-full sm:w-auto" />
        )}
      </div>
      {status !== 'signedIn' && <p className="text-xs">Sign in to check out and track your order.</p>}
      {error && (
        <div role="alert" className="flex w-full flex-wrap items-center justify-end gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          <span>{error}</span>
          {errorAction !== 'signOut' && (
            <Button type="button" size="sm" variant="outline" className="border-red-300 bg-white text-red-700 hover:bg-red-50 hover:text-red-700" disabled={isSigningIn} onClick={() => { void signIn(); }}>Try again</Button>
          )}
        </div>
      )}
    </div>
  );
}
