'use client';

import React from 'react';
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline';

import { WalletButton, type WalletState } from '@/components/site/WalletButton';

interface Props {
  wallet: WalletState;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  /** The builder's three-pane layout: from xl the header spans the full width, like the panes. */
  wide?: boolean;
  ready?: boolean;
}

const navLink =
  'rounded-md px-3 py-2 text-sm font-medium text-slate-600 transition hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:text-white';

// The site header: skip link, brand, section links (visitors only), dark-mode
// toggle and the wallet control. Static, not sticky.
export function SiteHeader({ wallet, darkMode, onToggleDarkMode, wide = false, ready = true }: Props) {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-900 focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:bg-slate-800 dark:focus:text-white"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-200 dark:border-slate-800">
        <div
          className={`mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3${wide ? ' xl:max-w-none xl:px-6' : ''}`}
        >
          <div className="flex min-w-0 items-center gap-6">
            <a
              href="/"
              className="flex items-center gap-2 rounded-md text-lg font-bold tracking-tight text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-white"
            >
              <svg viewBox="0 0 24 24" className="h-7 w-7 shrink-0" aria-hidden="true" focusable="false">
                <rect width="24" height="24" rx="7" className="fill-blue-600" />
                <path
                  d="M6.5 8h1.8l1.3 6.2h6.2l1.2-4.7H9.2"
                  fill="none"
                  stroke="white"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="10.4" cy="17.2" r="1.1" fill="white" />
                <circle cx="15.2" cy="17.2" r="1.1" fill="white" />
              </svg>
              <span className="truncate">SoroCart</span>
            </a>
            {ready && !wallet.isConnected && (
              <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
                <a href="#how-it-works" className={navLink}>How it works</a>
                <a href="#templates" className={navLink}>Templates</a>
                <a href="#features" className={navLink}>Features</a>
              </nav>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle dark mode"
              aria-pressed={darkMode}
              className="rounded-full bg-slate-200 p-2 transition hover:bg-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-700 dark:hover:bg-slate-600"
            >
              {darkMode ? (
                <SunIcon className="h-5 w-5 text-yellow-400" aria-hidden="true" />
              ) : (
                <MoonIcon className="h-5 w-5 text-slate-800" aria-hidden="true" />
              )}
            </button>
            {ready ? <WalletButton wallet={wallet} /> : (
              <div data-wallet-placeholder aria-hidden="true" className="h-9 w-36 rounded-full bg-slate-100 dark:bg-slate-800" />
            )}
          </div>
        </div>
      </header>
    </>
  );
}
