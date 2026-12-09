'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';

import { Button } from '@/components/ui/button';
import { shortAddress } from '@/lib/shortAddress';
import { VARIAL_INSTALL_URL, WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import { WalletChooser, type WalletChoice } from './WalletChooser';

export interface WalletState {
  isConnected: boolean;
  publicKey: string | null;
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

// The wallet control: a Connect button, or, once connected, a chip with the
// short address that opens copy, disconnect and verification/switch actions.
export function WalletButton({ wallet }: { wallet: WalletState }) {
  const { isConnected, publicKey, isLoading, error, onConnect, onDisconnect, needsVerification, choices } = wallet;
  const multipleWallets = (choices?.length ?? 0) > 1;
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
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

  // Disconnecting (or losing the session) must not leave a stale open menu.
  useEffect(() => {
    if (!isConnected) setOpen(false);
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
      {isConnected && publicKey ? (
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
            <span className="font-mono text-xs">{shortAddress(publicKey)}</span>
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
              aria-label="Wallet"
              onKeyDown={onMenuKeyDown}
              className="absolute right-0 top-full z-30 mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-800"
            >
              <li role="none">
                <button type="button" role="menuitem" onClick={copy} className={itemClass}>
                  Copy address
                </button>
              </li>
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
                  Disconnect
                </button>
              </li>
              {(needsVerification || !multipleWallets) && (
                <li role="none">
                  <button type="button" role="menuitem" disabled={isLoading} onClick={() => { close(true); (needsVerification ? wallet.onVerify ?? onConnect : onConnect)(); }} className={itemClass}>
                    {needsVerification ? 'Verify wallet' : 'Switch wallet'}
                  </button>
                </li>
              )}
              {multipleWallets && choices?.map(({ name, select }) => (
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
        <WalletChooser wallets={choices} purpose="connect">
          <Button
            type="button"
            onClick={multipleWallets ? undefined : onConnect}
            disabled={isLoading}
            aria-busy={isLoading}
            className="h-9 rounded-full bg-blue-600 px-4 font-semibold text-white shadow hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:bg-blue-400 disabled:opacity-100 dark:focus-visible:ring-offset-slate-900"
          >
            {isLoading ? 'Connecting...' : 'Connect wallet'}
          </Button>

        </WalletChooser>
      )}
      {error && !open && (
        <div role="alert" className="absolute right-0 top-full z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 shadow dark:border-red-900 dark:bg-red-950 dark:text-red-300">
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
      )}
      <div role="status" className="sr-only">
        {status}
      </div>
    </div>
  );
}
