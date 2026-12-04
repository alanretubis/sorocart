'use client';

import React from 'react';
import {
  ArrowRightIcon,
  ArrowTopRightOnSquareIcon,
  BanknotesIcon,
  CursorArrowRaysIcon,
  DevicePhoneMobileIcon,
  EnvelopeIcon,
  KeyIcon,
  Squares2X2Icon,
  WalletIcon,
} from '@heroicons/react/24/outline';

import { Button } from '@/components/ui/button';
import type { WalletState } from '@/components/site/WalletButton';
import { WalletChooser } from '@/components/site/WalletChooser';
import { STORE_TEMPLATES } from '@/lib/templates';
import { VARIAL_INSTALL_URL } from '@/lib/stellar/varial';

type Icon = React.ComponentType<React.SVGProps<SVGSVGElement>>;

const STEPS: readonly { title: string; text: string }[] = [
  {
    title: 'Connect your wallet',
    text: 'Your Varial wallet is your login. There is no password to remember.',
  },
  {
    title: 'Choose a template and make it yours',
    text: 'Start from a ready-made store, then add, drag and edit blocks to suit your shop.',
  },
  {
    title: 'Publish and share your store',
    text: 'Publish when you are ready and share the link with your customers.',
  },
];

const FEATURES: readonly { title: string; text: string; icon: Icon }[] = [
  {
    title: 'Drag-and-drop builder',
    text: 'Arrange headers, product grids, galleries and more by dragging them into place.',
    icon: CursorArrowRaysIcon,
  },
  {
    title: 'Templates and sample products',
    text: 'Begin with a ready-made layout and optional sample products you can replace later.',
    icon: Squares2X2Icon,
  },
  {
    title: 'Installable on your phone',
    text: 'Add the builder to your home screen and open it like an app.',
    icon: DevicePhoneMobileIcon,
  },
  {
    title: 'Priced in Stellar assets',
    text: 'Set prices in XLM or another Stellar asset code.',
    icon: BanknotesIcon,
  },
  {
    title: 'Sign in with your wallet',
    text: 'No passwords and no separate account: connecting your wallet signs you in.',
    icon: KeyIcon,
  },
  {
    title: 'Contact form and newsletter',
    text: 'Let customers send you a message or sign up for your news from your store.',
    icon: EnvelopeIcon,
  },
];

const sectionHeading = 'text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white';
const sectionLead = 'mt-3 text-base text-slate-600 sm:text-lg dark:text-slate-300';

// A "Connect wallet" button with its error, wired to the shared wallet state.
// The landing page has two of these areas (hero and closing band). Only the
// hero's error is an alert, so a screen reader announces it once.
function ConnectArea({ wallet, onBand }: { wallet: WalletState; onBand: boolean }) {
  const { isLoading, error, onConnect, choices } = wallet;
  return (
    <div data-cta className="flex flex-col items-center gap-3 sm:items-start">
      <WalletChooser wallets={choices} purpose="connect">
        <Button
          type="button"
          onClick={(choices?.length ?? 0) > 1 ? undefined : onConnect}
          disabled={isLoading}
          aria-busy={isLoading}
          className={
            onBand
              ? 'h-12 rounded-full bg-white px-7 text-base font-semibold text-blue-700 shadow-lg hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-blue-600 disabled:opacity-80 dark:bg-white dark:text-blue-800 dark:focus-visible:ring-offset-blue-700'
              : 'h-12 rounded-full bg-blue-600 px-7 text-base font-semibold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:bg-blue-400 disabled:opacity-100 dark:shadow-blue-900/40 dark:focus-visible:ring-offset-slate-950'
          }
        >
          <WalletIcon className="h-5 w-5" aria-hidden="true" />
          {isLoading ? 'Connecting...' : 'Connect wallet'}
        </Button>
      </WalletChooser>
      {error && (
        <p
          role={onBand ? undefined : 'alert'}
          className="max-w-sm rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {error}
        </p>
      )}
    </div>
  );
}

// The hero's decoration: a stylised store window with a few blocks and a
// wallet badge. Pure markup, hidden from assistive technology.
function HeroIllustration() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-md select-none lg:max-w-lg">
      <div className="absolute -inset-6 rounded-[2.5rem] bg-gradient-to-tr from-blue-200/60 via-indigo-100/40 to-sky-100/60 blur-2xl dark:from-blue-900/40 dark:via-indigo-900/30 dark:to-sky-900/30" />
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/40">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
          <span className="h-2.5 w-2.5 rounded-full bg-red-300 dark:bg-red-400/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-300 dark:bg-amber-400/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-300 dark:bg-emerald-400/70" />
          <span className="ml-3 h-5 flex-1 rounded-full bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700" />
        </div>
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <span className="h-3 w-20 rounded-full bg-slate-800 dark:bg-slate-200" />
            <span className="flex gap-2">
              <span className="h-2 w-8 rounded-full bg-slate-200 dark:bg-slate-700" />
              <span className="h-2 w-8 rounded-full bg-slate-200 dark:bg-slate-700" />
              <span className="h-2 w-8 rounded-full bg-slate-200 dark:bg-slate-700" />
            </span>
          </div>
          <div className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 p-4">
            <span className="block h-3 w-2/3 rounded-full bg-white/90" />
            <span className="mt-2 block h-2 w-1/2 rounded-full bg-white/60" />
            <span className="mt-4 block h-6 w-24 rounded-full bg-white" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 p-2 dark:border-slate-700">
              <div className="aspect-square rounded-lg bg-rose-100 dark:bg-rose-900/50" />
              <span className="mt-2 block h-2 w-3/4 rounded-full bg-slate-200 dark:bg-slate-700" />
              <span className="mt-1.5 block h-2 w-1/3 rounded-full bg-blue-200 dark:bg-blue-800" />
            </div>
            <div className="rounded-xl border-2 border-dashed border-blue-400 bg-blue-50/60 p-2 shadow-lg -rotate-3 dark:border-blue-500 dark:bg-blue-950/50">
              <div className="aspect-square rounded-lg bg-amber-100 dark:bg-amber-900/50" />
              <span className="mt-2 block h-2 w-3/4 rounded-full bg-slate-200 dark:bg-slate-700" />
              <span className="mt-1.5 block h-2 w-1/3 rounded-full bg-blue-200 dark:bg-blue-800" />
            </div>
            <div className="rounded-xl border border-slate-200 p-2 dark:border-slate-700">
              <div className="aspect-square rounded-lg bg-emerald-100 dark:bg-emerald-900/50" />
              <span className="mt-2 block h-2 w-3/4 rounded-full bg-slate-200 dark:bg-slate-700" />
              <span className="mt-1.5 block h-2 w-1/3 rounded-full bg-blue-200 dark:bg-blue-800" />
            </div>
          </div>
        </div>
      </div>
      <div className="absolute -bottom-5 right-3 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-xl sm:-right-4 dark:border-slate-700 dark:bg-slate-800">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-200">
          <WalletIcon className="h-4 w-4" />
        </span>
        <span className="flex flex-col gap-1">
          <span className="h-2 w-16 rounded-full bg-slate-300 dark:bg-slate-600" />
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span className="h-1.5 w-10 rounded-full bg-slate-200 dark:bg-slate-700" />
          </span>
        </span>
      </div>
    </div>
  );
}

// The page a visitor sees before connecting a wallet. It reads the wallet
// state only; the page that renders it owns the wallet hook.
export function LandingPage({ wallet }: { wallet: WalletState }) {
  // Derived at render so the showcase follows the template collection.
  const templates = STORE_TEMPLATES.filter((t) => t.id !== 'blank');

  return (
    <div data-landing className="bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-blue-50 via-white to-white dark:from-slate-900 dark:via-slate-950 dark:to-slate-950">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-blue-300/30 blur-3xl sm:left-1/4 dark:bg-blue-700/20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-24 h-80 w-80 rounded-full bg-indigo-200/40 blur-3xl dark:bg-indigo-800/20"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-2 lg:gap-12 lg:pb-28 lg:pt-24">
          <div className="text-center sm:text-left">
            <p className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/80 px-3 py-1 text-sm font-medium text-blue-700 dark:border-blue-900 dark:bg-slate-900/80 dark:text-blue-300">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400" aria-hidden="true" />
              Store builder on the Stellar network
            </p>
            <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-6xl dark:text-white">
              Build your own online store in minutes
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600 sm:text-xl dark:text-slate-300">
              Pick a ready-made template, arrange blocks by dragging them, and publish a store with a link you can
              share. Your Stellar wallet is your login.
            </p>
            <div className="mt-8 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <ConnectArea wallet={wallet} onBand={false} />
              <a
                href="#how-it-works"
                className="inline-flex h-12 items-center gap-2 rounded-full px-5 text-base font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                See how it works
                <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>
          <HeroIllustration />
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-4 border-t border-slate-100 py-20 sm:py-24 dark:border-slate-900">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={sectionHeading}>How it works</h2>
            <p className={sectionLead}>Three steps from an empty page to a store you can share.</p>
          </div>
          <div className="relative mt-14">
            <div
              aria-hidden="true"
              className="absolute left-[16.67%] right-[16.67%] top-6 hidden h-0.5 bg-gradient-to-r from-blue-200 via-blue-300 to-blue-200 md:block dark:from-blue-900 dark:via-blue-800 dark:to-blue-900"
            />
            <ol className="relative grid gap-10 md:grid-cols-3 md:gap-8">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex gap-5 md:flex-col md:items-center md:text-center">
                  <span
                    aria-hidden="true"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-600 text-lg font-bold text-white shadow-lg shadow-blue-600/25 ring-8 ring-white dark:ring-slate-950"
                  >
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{step.title}</h3>
                    <p className="mt-2 text-slate-600 dark:text-slate-300">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Templates */}
      <section id="templates" className="scroll-mt-4 bg-slate-50 py-20 sm:py-24 dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={sectionHeading}>Start from a template</h2>
            <p className={sectionLead}>Each template sets up pages, blocks and a theme. Change anything you like afterwards.</p>
          </div>
          <ul className="mt-14 flex flex-wrap justify-center gap-6">
            {templates.map((t) => (
              // The calc() widths assume the list's gap-6 (1.5rem): two columns
              // lose half a gap each, three columns lose two gaps between them.
              <li
                key={t.id}
                className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition sm:w-[calc(50%-0.75rem)] lg:w-[calc((100%-3rem)/3)] hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-950"
              >
                {t.thumbnail && (
                  // Decorative; next/image is not used for bundled SVG thumbnails.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={t.thumbnail}
                    alt=""
                    loading="lazy"
                    className="aspect-[20/13] w-full border-b border-slate-200 bg-slate-100 object-cover dark:border-slate-800 dark:bg-slate-800"
                  />
                )}
                <div className="p-5">
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{t.name}</h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-4 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className={sectionHeading}>Everything you need</h2>
            <p className={sectionLead}>The tools to build and share a small online store.</p>
          </div>
          <ul className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ title, text, icon: FeatureIcon }) => (
              <li
                key={title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  <FeatureIcon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-lg font-semibold text-slate-900 dark:text-white">{title}</h3>
                <p className="mt-2 text-slate-600 dark:text-slate-300">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Wallet help */}
      <section className="pb-20 sm:pb-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-6 rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-center sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
              <WalletIcon className="h-7 w-7" aria-hidden="true" />
            </span>
            <div className="flex-1">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">New to wallets?</h2>
              <p className="mt-2 text-slate-600 dark:text-slate-300">
                To connect, you need the Varial wallet extension in your browser. Install it, create or import a
                wallet, then come back and select Connect wallet.
              </p>
            </div>
            <a
              href={VARIAL_INSTALL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              Get the Varial extension
              <span className="sr-only"> (opens in a new tab)</span>
              <ArrowTopRightOnSquareIcon className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="px-4 pb-20 sm:px-6 sm:pb-24">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-2xl bg-blue-600 px-6 py-14 text-center shadow-xl sm:px-12 dark:bg-blue-700">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-indigo-700/40 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-blue-800/40 blur-2xl"
          />
          <div className="relative flex flex-col items-center">
            <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Ready to open your store?</h2>
            <p className="mt-3 max-w-xl text-lg text-white">
              Connect your wallet to start building. Your store is saved under your wallet address.
            </p>
            <div className="mt-8">
              <ConnectArea wallet={wallet} onBand />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
