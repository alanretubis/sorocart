'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { shortAddress } from '@/lib/shortAddress';
import { VARIAL_INSTALL_URL, WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import type { OwnerAccount } from '@/store/authStore';
import { AccountSettings } from '@/components/site/AccountSettings';
import { emailSignInOffered } from '@/lib/emailSignIn';
import { EmailCodeForm } from './EmailCodeForm';
import { GoogleSignInLink, SignInChoices } from './SignInChoices';
import { type WalletChoice } from './WalletChooser';

export interface WalletState {
  // Signed in to an account (with or without a wallet).
  isConnected: boolean;
  // The account's wallet, null without one.
  publicKey: string | null;
  account?: OwnerAccount | null;
  // Reads the session again after a sign-in by code or a change in account settings. Resolves to null when that
  // read failed.
  onSignedIn?: () => void | Promise<unknown>;
  isLoading: boolean;
  error: string | null;
  onConnect: () => void;
  choices?: WalletChoice[];
  onVerify?: () => void;
  onDisconnect: () => void;
  needsVerification?: boolean;
}

// How long the copy result stays in the live region.
const STATUS_MS = 3000;

const itemClass =
  'block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none dark:text-slate-200 dark:hover:bg-slate-700 dark:focus-visible:bg-slate-700';

// The account control: a Sign in button (Google, emailed code or wallet), or, once signed in, a chip with the
// short wallet address (or the email) that opens copy, account settings, sign-out and wallet actions.
export function WalletButton({ wallet }: { wallet: WalletState }) {
  const { isConnected, publicKey, account, isLoading, onConnect, onDisconnect, needsVerification, choices } = wallet;
  const multipleWallets = (choices?.length ?? 0) > 1;
  // Switching wallets is signing in to another account, offered to wallet sessions only.
  const walletSession = account ? account.method === 'WALLET' : publicKey !== null;
  const [signInOpen, setSignInOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Signing in again to the same account, in place, after its session expired (a wallet session verifies its wallet).
  const [signInAgainOpen, setSignInAgainOpen] = useState(false);
  // The code was accepted but the session could not be read: the code is used, so only the read is tried again.
  const [sessionUnread, setSessionUnread] = useState(false);
  const [readingSession, setReadingSession] = useState(false);
  const canSignInAgain = !!needsVerification && !!account && !walletSession;
  const closeSignInAgain = () => { setSignInAgainOpen(false); setSessionUnread(false); };
  const finishSignInAgain = async () => {
    if (readingSession) return;
    setReadingSession(true);
    try {
      if (await wallet.onSignedIn?.() === null) setSessionUnread(true);
      else closeSignInAgain();
    } finally {
      setReadingSession(false);
    }
  };
  // A sign-in or sign-out ends whatever the other state had open, so it can't come back later.
  useEffect(() => {
    setSignInOpen(false);
    setSettingsOpen(false);
    setSignInAgainOpen(false);
    setSessionUnread(false);
  }, [isConnected]);
  const chipLabel = publicKey ? shortAddress(publicKey) : account?.email ?? 'Account';
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const signInRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  // Set by a keyboard open so focus moves to the first item. A pointer open
  // leaves focus on the chip, where the pointer put it.
  const focusFirst = useRef(false);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) chipRef.current?.focus();
  }, []);

  // These dialogs have no trigger of their own, so focus goes back to the account control when they close: the
  // account button once signed in, else Sign in.
  const returnFocus = (event: Event) => {
    const target = chipRef.current ?? signInRef.current;
    if (!target?.isConnected) return;
    event.preventDefault();
    target.focus();
  };

  const announce = (text: string) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    setStatus(text);
    statusTimer.current = setTimeout(() => setStatus(''), STATUS_MS);
  };

  useEffect(
    () => () => {
      if (statusTimer.current) clearTimeout(statusTimer.current);
    },
    [],
  );

  // Moves focus into the menu after a keyboard open.
  useEffect(() => {
    if (open && focusFirst.current) items()[0]?.focus();
    focusFirst.current = false;
  }, [open]);

  // A pointer press outside the control closes the menu.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent | MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  // Signing out (or losing the session) must not leave a stale open menu or dialog; signing in closes the
  // sign-in dialog.
  useEffect(() => {
    if (!isConnected) { setOpen(false); setSettingsOpen(false); } else setSignInOpen(false);
  }, [isConnected]);

  const onChipKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusFirst.current = true;
      if (open) items()[0]?.focus();
      else setOpen(true);
    } else if (e.key === 'Enter' || e.key === ' ') {
      focusFirst.current = true;
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = (index + 1) % list.length;
    else if (e.key === 'ArrowUp') next = (index - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    if (next === null) return;
    e.preventDefault();
    list[next]?.focus();
  };

  const onRootKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      close(true);
    }
  };

  // Focus moving to something outside the control closes the menu.
  const onRootBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const to = e.relatedTarget as Node | null;
    if (open && to && !rootRef.current?.contains(to)) setOpen(false);
  };

  const copy = async () => {
    close(true);
    try {
      if (!navigator.clipboard || !publicKey) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(publicKey);
      announce('Address copied');
    } catch {
      announce('Could not copy');
    }
  };

  return (
    <div ref={rootRef} className="relative" onKeyDown={onRootKeyDown} onBlur={onRootBlur}>
      {isConnected ? (
        <>
          <button
            ref={chipRef}
            type="button"
            disabled={isLoading}
            aria-busy={isLoading}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onPointerDown={() => {
              focusFirst.current = false;
            }}
            onKeyDown={onChipKeyDown}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 text-slate-800 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className={publicKey ? 'font-mono text-xs' : 'max-w-[9rem] truncate text-xs sm:max-w-[14rem]'}>{chipLabel}</span>
            <ChevronDownIcon
              className={`h-4 w-4 shrink-0 text-slate-500 transition-transform dark:text-slate-400 ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {open && (
            <ul
              id={menuId}
              ref={menuRef}
              role="menu"
              aria-label="Account"
              onKeyDown={onMenuKeyDown}
              className="absolute right-0 top-full z-30 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-800"
            >
              {publicKey && (
                <li role="none">
                  <button type="button" role="menuitem" onClick={copy} className={itemClass}>
                    Copy address
                  </button>
                </li>
              )}
              {account && (
                <li role="none">
                  <button type="button" role="menuitem" onClick={() => { setOpen(false); setSettingsOpen(true); }} className={itemClass}>
                    Account settings
                  </button>
                </li>
              )}
              {canSignInAgain && (
                <li role="none">
                  <button type="button" role="menuitem" onClick={() => { setOpen(false); setSignInAgainOpen(true); }} className={itemClass}>
                    Sign in again
                  </button>
                </li>
              )}
              <li role="none">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onDisconnect();
                  }}
                  className={`${itemClass} text-red-600 hover:text-red-700 dark:text-red-400`}
                >
                  Sign out
                </button>
              </li>
              {(needsVerification ? publicKey !== null : walletSession && !multipleWallets) && (
                <li role="none">
                  <button type="button" role="menuitem" disabled={isLoading} onClick={() => { close(true); (needsVerification ? wallet.onVerify ?? onConnect : onConnect)(); }} className={itemClass}>
                    {needsVerification ? 'Verify wallet' : 'Switch wallet'}
                  </button>
                </li>
              )}
              {walletSession && multipleWallets && choices?.map(({ name, select }) => (
                <li key={name} role="none">
                  <button type="button" role="menuitem" onClick={() => { close(true); select(); }} className={itemClass}>
                    Connect with {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <Button
          ref={signInRef}
          type="button"
          onClick={() => setSignInOpen(true)}
          disabled={isLoading}
          aria-busy={isLoading}
          className="h-9 rounded-full bg-blue-600 px-4 font-semibold text-white shadow hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:bg-blue-400 disabled:opacity-100 dark:focus-visible:ring-offset-slate-900"
        >
          {isLoading ? 'Connecting...' : 'Sign in'}
        </Button>
      )}
      <Dialog open={signInOpen && !isConnected} onOpenChange={setSignInOpen}>
        <DialogContent onCloseAutoFocus={returnFocus} className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>Sign in to SoroCart</DialogTitle>
            <DialogDescription>New here? Signing in creates your account.</DialogDescription>
          </DialogHeader>
          <SignInChoices wallet={wallet} onSignedIn={() => wallet.onSignedIn?.()} className="max-w-none" />
        </DialogContent>
      </Dialog>
      {account && (
        <Dialog open={settingsOpen && isConnected} onOpenChange={setSettingsOpen}>
          <DialogContent onCloseAutoFocus={returnFocus} className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl">
            <DialogHeader>
              <DialogTitle>Account settings</DialogTitle>
              <DialogDescription>The ways you can sign in, the wallet your stores are paid to, and your data.</DialogDescription>
            </DialogHeader>
            <AccountSettings key={account.id} account={account} onChanged={() => wallet.onSignedIn?.()} />
          </DialogContent>
        </Dialog>
      )}
      {account && (
        <Dialog open={signInAgainOpen && canSignInAgain} onOpenChange={(next) => { if (!next) closeSignInAgain(); }}>
          <DialogContent onCloseAutoFocus={returnFocus} className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl">
            <DialogHeader>
              <DialogTitle>Sign in again</DialogTitle>
              <DialogDescription>
                {account.email && emailSignInOffered()
                  ? 'Your session expired. Your edits stay on screen.'
                  : "Your session expired. Changes you haven't saved will be lost when you continue with Google."}
              </DialogDescription>
            </DialogHeader>
            {sessionUnread ? (
              <div className="grid gap-3">
                <Alert variant="destructive">Your code was accepted, but we couldn&apos;t check your session. Your edits are still on screen.</Alert>
                {/* Takes the focus the code form had; aria-disabled while loading so it keeps it. */}
                <Button type="button" autoFocus className="justify-self-start aria-disabled:opacity-50" aria-disabled={readingSession || undefined}
                  aria-busy={readingSession || undefined} onClick={() => { void finishSignInAgain(); }}>
                  {readingSession ? 'Checking…' : 'Try again'}
                </Button>
              </div>
            ) : account.email && emailSignInOffered()
              ? <EmailCodeForm email={account.email} onVerified={finishSignInAgain} />
              : <GoogleSignInLink />}
          </DialogContent>
        </Dialog>
      )}
      <div role="status" className="sr-only">
        {status}
      </div>
    </div>
  );
}

// Why signing in or reading the session failed. On its own line of the header, in the page's flow: floating under the
// account control it covered the builder's Save changes button.
export function WalletError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div role="alert" className="border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      <p>{error}</p>
      {/* No wallet answered: say where to get one, and let the owner reload once it is installed. */}
      {error === WALLET_NOT_FOUND && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <a href={VARIAL_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
            Install Varial<span className="sr-only"> (opens in a new tab)</span>
          </a>
          <button type="button" onClick={() => window.location.reload()} className="rounded border border-red-300 px-2 py-0.5 font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900">
            I&apos;ve installed it
          </button>
        </div>
      )}
    </div>
  );
}
