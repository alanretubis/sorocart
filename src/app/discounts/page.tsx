'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { useProducts } from '@/hooks/useProducts';
import { useAuthHydrated } from '@/hooks/useAuthHydrated';
import { ownerHref, useSelectedStore } from '@/hooks/useSelectedStore';
import { StoreSwitcher } from '@/components/builder/StoreSwitcher';
import { StoreNotFound } from '@/components/builder/StoreNotFound';
import { LoadFailed } from '@/components/builder/LoadFailed';
import { OwnerPageFallback } from '@/components/site/OwnerPageFallback';
import { SiteHeader } from '@/components/site/SiteHeader';
import type { WalletState } from '@/components/site/WalletButton';
import { DiscountsPanel } from '@/components/builder/DiscountsPanel';
import { Card } from '@/components/ui/card';
import { Toaster } from '@/components/ui/sonner';
import { buttonVariants } from '@/components/ui/button';

// The owner's discount codes. Owner-only, like the builder: the API enforces ownership,
// and this page shows nothing without a verified wallet session.
// The page reads the selected store from the URL (?store=), which needs a Suspense boundary.
export default function DiscountsPage() {
  return (
    <Suspense fallback={<OwnerPageFallback />}>
      <DiscountsPageContent />
    </Suspense>
  );
}

function DiscountsPageContent() {
  const router = useRouter();
  const { account, publicKey, isConnected } = useAuthStore();
  // Owner data is keyed by the signed-in account, with or without a wallet.
  const ownerKey = account?.id ?? null;
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark'); else root.classList.remove('dark');
  }, [darkMode]);

  const storageReady = useAuthHydrated();
  const { connectFreighter, connectWallet, wallets, verifyWallet, handleDisconnect, refreshSession, isLoading, error, sessionReady, needsVerification } = useStellarWallet(storageReady);
  const hydrated = storageReady && sessionReady;
  // Product currencies feed the currency choices; XLM and USDC are offered while they load.
  // The store this page shows: ?store= in the URL, else the owner's first store.
  const selected = useSelectedStore(hydrated && isConnected ? ownerKey : null);
  const storeId = selected.storeId;
  const owner = hydrated && isConnected && selected.ready && !selected.notFound && !selected.loadFailed ? ownerKey : null;
  const { products } = useProducts(owner, false, storeId);
  const wallet: WalletState = {
    isConnected,
    publicKey,
    account,
    onSignedIn: refreshSession,
    isLoading,
    error,
    onConnect: connectFreighter,
    choices: wallets?.map((name) => ({ name, select: () => { void connectWallet(name); } })),
    onVerify: verifyWallet,
    onDisconnect: () => { void handleDisconnect(); },
    needsVerification,
  };

  const header = (
    <SiteHeader wallet={wallet} ready={hydrated} darkMode={darkMode} onToggleDarkMode={() => setDarkMode((d) => !d)} />
  );

  // Also while the owner's stores load: the store is not known yet.
  if (!hydrated || (isConnected && !selected.ready)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        {header}
        <main id="main" tabIndex={-1} aria-busy="true" className="focus:outline-none" />
      </div>
    );
  }

  if (!isConnected || ownerKey === null) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        {header}
        <main id="main" tabIndex={-1} className="px-4 py-12 focus:outline-none">
          <div className="mx-auto max-w-xl text-center">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Discounts</h1>
            <p className="mt-2 text-slate-600 dark:text-slate-400">Sign in to manage your discount codes.</p>
            <Link href="/" className={buttonVariants({ className: 'mt-6' })}>Go to the builder</Link>
          </div>
        </main>
        <Toaster />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 transition-colors duration-300">
      {header}
      <main id="main" tabIndex={-1} className="px-4 py-8 focus:outline-none">
        <div className="mx-auto max-w-4xl">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Discounts</h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Create codes your shoppers can enter at checkout.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StoreSwitcher accountId={ownerKey} stores={selected.stores} storeId={storeId} limit={selected.limit} limitMessage={selected.limitMessage} onSelect={selected.select}
                onCreated={(store) => router.push(ownerHref('/', store.id))} />
              <Link href={ownerHref('/', selected.requestedId)} className={buttonVariants({ variant: 'outline' })}>Back to builder</Link>
            </div>
          </div>
          {selected.notFound ? <StoreNotFound href="/discounts" /> : selected.loadFailed ? <LoadFailed what="stores" message={selected.loadMessage} onRetry={selected.refresh} /> : <Card className="p-4 sm:p-6">
            <DiscountsPanel key={storeId ?? ''} accountId={ownerKey} products={products} storeId={storeId} />
          </Card>}
        </div>
      </main>
      <Toaster />
    </div>
  );
}
