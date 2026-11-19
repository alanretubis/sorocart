'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowRightOnRectangleIcon, ChevronDownIcon, ClipboardDocumentListIcon, ShoppingCartIcon } from '@heroicons/react/24/outline';
import { Button, buttonVariants } from '@/components/ui/button';
import { GoogleSignInButton } from '@/components/storefront/GoogleSignInButton';
import { cn } from '@/lib/utils';
import { useShopper } from '@/hooks/useShopper';
import { useCart } from '@/hooks/useCart';
import { useVisiblePoll } from '@/hooks/useVisiblePoll';

// Fixed colours, like the Google button: they must read on any store colour.
const CONTROL = cn(buttonVariants({ variant: 'outline' }), 'h-9 gap-2 border-slate-300 bg-white px-2.5 font-medium text-slate-900 hover:bg-slate-100 hover:text-slate-900 lg:px-3');
// Below lg only the icon shows; the words stay as the control's accessible name.
const WORDS = 'sr-only lg:not-sr-only';
// A store reply or proposal waiting on the shopper: a dot for the eye; the words go in the link's name.
const DOT = 'h-2 w-2 shrink-0 rounded-full bg-red-600';
const POLL_MS = 30_000;

// The shopper's controls in the store header's top bar: an account button that opens a small panel (who is signed
// in, My orders, Sign out) and Cart; from lg My orders is also a button of its own. Signed out: Sign in with Google
// and Cart. One compact row at every width.
export function ShopperHeaderControls({ publicKey }: { publicKey: string }) {
  const { status, account, error, errorAction, isSigningIn, isSigningOut, signIn, signOut } = useShopper(publicKey);
  const cart = useCart();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [issueAlert, setIssueAlert] = useState(false);
  const signedInNow = status === 'signedIn' && !!account;

  // Whether any of this shopper's issues here has a store reply or proposal to look at. A failed check changes nothing.
  const checkIssues = useCallback(async () => {
    try {
      const res = await fetch(`/api/shopper/issues?store=${encodeURIComponent(publicKey)}`);
      const data: unknown = await res.json();
      if (res.ok) setIssueAlert(typeof data === 'object' && data !== null && (data as { alert?: unknown }).alert === true);
    } catch {
      // Offline or signed out meanwhile: keep what is shown.
    }
  }, [publicKey]);
  useEffect(() => {
    if (signedInNow) void checkIssues();
    else setIssueAlert(false);
  }, [signedInNow, checkIssues]);
  useVisiblePoll(() => { void checkIssues(); }, POLL_MS, signedInNow);

  // A press anywhere else closes the panel.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  if (status === 'loading') return <div role="group" aria-label="Shopper account" aria-busy="true" className="h-9" />;

  const signedIn = status === 'signedIn' && account;
  const label = account ? account.name ?? account.email : '';
  const shortName = account ? (account.name?.trim().split(/\s+/)[0] || account.email.split('@')[0]) : '';
  const initial = Array.from(label)[0]?.toUpperCase() ?? '';

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label="Shopper account"
      className="relative flex items-center gap-2 text-sm"
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); buttonRef.current?.focus(); } }}
      onBlur={(e) => { if (open && !rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      {signedIn && (
        <a href={`/store/${publicKey}/orders`} className={cn(CONTROL, 'hidden lg:inline-flex')}>
          <ClipboardDocumentListIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className={WORDS}>My orders</span>
          {issueAlert && <><span data-testid="issue-dot" aria-hidden="true" className={DOT} /><span className="sr-only"> (new reply)</span></>}
        </a>
      )}
      {signedIn ? (
        <>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            onClick={() => setOpen((o) => !o)}
            className={cn(CONTROL, 'pl-1.5 lg:pl-1.5')}
          >
            <span aria-hidden="true" className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">
              {initial}
              {/* Below lg My orders lives in the panel, so the dot shows here too; the panel link carries the words. */}
              {issueAlert && <span data-testid="issue-dot" aria-hidden="true" className={cn(DOT, 'absolute -right-0.5 -top-0.5 ring-2 ring-white')} />}
            </span>
            {/* The name read out is "Account: {full name}", which contains the short name shown. */}
            <span aria-hidden="true" className="hidden max-w-[8rem] truncate lg:inline">{shortName}</span>
            <span className="sr-only">{`Account: ${label}`}</span>
            <ChevronDownIcon aria-hidden="true" className={cn('h-4 w-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
          </button>
          {open && (
            <div id={panelId} className="absolute right-0 top-full z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-3 text-slate-900 shadow-lg">
              <p className="break-words text-sm">{`Signed in as ${label}`}</p>
              <a href={`/store/${publicKey}/orders`} className="mt-3 flex items-center gap-2 rounded-md px-2 py-1.5 font-medium hover:bg-slate-100">
                <ClipboardDocumentListIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
                My orders
                {issueAlert && <><span data-testid="issue-dot" aria-hidden="true" className={DOT} /><span className="sr-only"> (new reply)</span></>}
              </a>
              {error && <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-medium text-red-700">{error}</p>}
              <Button type="button" variant="outline" className="mt-2 w-full gap-2 border-slate-300 bg-white font-medium text-slate-900 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-700 disabled:opacity-100" disabled={isSigningOut} aria-busy={isSigningOut || undefined} onClick={() => { void signOut(); }}>
                <ArrowRightOnRectangleIcon aria-hidden="true" className="h-4 w-4" />
                {isSigningOut ? 'Signing out…' : 'Sign out'}
              </Button>
            </div>
          )}
        </>
      ) : (
        <GoogleSignInButton compact busy={isSigningIn} onClick={() => { void signIn(); }} className="h-9 px-2.5 lg:px-3" />
      )}
      {cart && (
        <a href={`/store/${publicKey}/cart`} className={CONTROL}>
          <ShoppingCartIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className={WORDS}>Cart</span>
          {/* The badge is for the eye; the count is read as "(n)" so the name stays "Cart (n)". */}
          {cart.itemCount > 0 && (
            <span data-testid="cart-badge" aria-hidden="true" className="min-w-[1.25rem] rounded-full bg-slate-800 px-1.5 py-0.5 text-center text-xs font-semibold leading-none text-white">{cart.itemCount}</span>
          )}
          <span className="sr-only">{` (${cart.itemCount})`}</span>
        </a>
      )}
      {error && !open && (
        <div role="alert" className="absolute right-0 top-full z-40 mt-2 flex w-72 max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 shadow">
          <span>{error}</span>
          {errorAction !== 'signOut' && (
            <Button type="button" size="sm" variant="outline" className="border-red-300 bg-white text-red-700 hover:bg-red-50 hover:text-red-700" disabled={isSigningIn} onClick={() => { void signIn(); }}>Try again</Button>
          )}
        </div>
      )}
    </div>
  );
}
