'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { useAuthHydrated } from '@/hooks/useAuthHydrated';
import { useProducts } from '@/hooks/useProducts';
import { SiteHeader } from '@/components/site/SiteHeader';
import type { WalletState } from '@/components/site/WalletButton';
import { ProductManagerPanel } from '@/components/builder/ProductManager';
import { Card } from '@/components/ui/card';
import { Toaster } from '@/components/ui/sonner';
import { buttonVariants } from '@/components/ui/button';

// The owner's product list, search, filters and add/edit form. Owner-only, like the builder:
// the API enforces ownership, and this page shows nothing without a verified wallet session.
export default function ProductsPage() {
  const { publicKey, isConnected } = useAuthStore();
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark'); else root.classList.remove('dark');
  }, [darkMode]);

  const storageReady = useAuthHydrated();
  const { connectFreighter, connectWallet, wallets, verifyWallet, handleDisconnect, isLoading, error, sessionReady, needsVerification } = useStellarWallet(storageReady);
  const hydrated = storageReady && sessionReady;
  const wallet: WalletState = {
    isConnected,
    publicKey,
    isLoading,
    error,
    onConnect: connectFreighter,
    choices: wallets?.map((name) => ({ name, select: () => { void connectWallet(name); } })),
    onVerify: verifyWallet,
    onDisconnect: () => { void handleDisconnect(); },
    needsVerification,
  };

  const productsHook = useProducts(hydrated && isConnected ? publicKey : null);

  const header = (
    <SiteHeader wallet={wallet} ready={hydrated} darkMode={darkMode} onToggleDarkMode={() => setDarkMode((d) => !d)} />
  );

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        {header}
        <main id="main" tabIndex={-1} aria-busy="true" className="focus:outline-none" />
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        {header}
        <main id="main" tabIndex={-1} className="px-4 py-12 focus:outline-none">
          <div className="mx-auto max-w-xl text-center">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Products</h1>
            <p className="mt-2 text-slate-600 dark:text-slate-400">Connect your wallet to manage your products.</p>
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
        <div className="mx-auto max-w-6xl">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Products</h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Add, edit, search and filter the products in your store.</p>
            </div>
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>Back to builder</Link>
          </div>
          <Card className="p-4 sm:p-6">
            <ProductManagerPanel
              products={productsHook.products}
              isLoading={productsHook.isLoading}
              addProduct={productsHook.addProduct}
              updateProduct={productsHook.updateProduct}
              removeProduct={productsHook.removeProduct}
            />
          </Card>
        </div>
      </main>
      <Toaster />
    </div>
  );
}
