'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { useAuthHydrated } from '@/hooks/useAuthHydrated';
import { ownerHref, useSelectedStore } from '@/hooks/useSelectedStore';
import { StoreSwitcher } from '@/components/builder/StoreSwitcher';
import { StoreNotFound } from '@/components/builder/StoreNotFound';
import { LoadFailed } from '@/components/builder/LoadFailed';
import { OwnerPageFallback } from '@/components/site/OwnerPageFallback';
import { useOrders } from '@/hooks/useOrders';
import { usePaymentSettings } from '@/hooks/usePaymentSettings';
import { PaymentSettingsCard } from '@/components/builder/PaymentSettingsCard';
import { SiteHeader } from '@/components/site/SiteHeader';
import type { WalletState } from '@/components/site/WalletButton';
import { OrdersPanel, type OrdersFilter } from '@/components/builder/OrdersPanel';
import { Toaster } from '@/components/ui/sonner';
import { Button, buttonVariants } from '@/components/ui/button';

// The list, starting on the filter the link asked for: the builder's Issues link opens /orders?filter=issues.
// useSearchParams needs a Suspense boundary for the static build, so this part sits in one.
function OrdersList(props: Omit<React.ComponentProps<typeof OrdersPanel>, 'initialFilter'>) {
  const params = useSearchParams();
  const initialFilter: OrdersFilter = params?.get('filter') === 'issues' ? 'ISSUES' : 'ALL';
  return <OrdersPanel {...props} initialFilter={initialFilter} />;
}

// The owner's orders. Owner-only, like the builder and the products page: the API enforces
// ownership, and this page shows nothing without a verified wallet session.
// The page reads the selected store from the URL (?store=), which needs a Suspense boundary.
export default function OrdersPage() {
  return (
    <Suspense fallback={<OwnerPageFallback />}>
      <OrdersPageContent />
    </Suspense>
  );
}

function OrdersPageContent() {
  const router = useRouter();
  const { account, publicKey, isConnected } = useAuthStore();
  // Owner data is keyed by the signed-in account, with or without a wallet.
  const ownerKey = account?.id ?? null;
  const [darkMode, setDarkMode] = useState(false);
  const [showPaymentSettings, setShowPaymentSettings] = useState(false);

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark'); else root.classList.remove('dark');
  }, [darkMode]);

  const storageReady = useAuthHydrated();
  const { connectFreighter, connectWallet, wallets, verifyWallet, handleDisconnect, refreshSession, isLoading, error, sessionReady, needsVerification } = useStellarWallet(storageReady);
  const hydrated = storageReady && sessionReady;
  const wallet: WalletState = {
    isConnected, publicKey, account, onSignedIn: refreshSession, isLoading, error,
    onConnect: connectFreighter,
    choices: wallets?.map((name) => ({ name, select: () => { void connectWallet(name); } })),
    onVerify: verifyWallet,
    onDisconnect: () => { void handleDisconnect(); },
    needsVerification,
  };

  // The store this page shows: ?store= in the URL, else the owner's first store.
  const selected = useSelectedStore(hydrated && isConnected ? ownerKey : null);
  const storeId = selected.storeId;
  const owner = hydrated && isConnected && selected.ready && !selected.notFound && !selected.loadFailed ? ownerKey : null;
  const orders = useOrders(owner, storeId);
  const paymentSettings = usePaymentSettings(owner, storeId, publicKey);
  // Offered beside an expired refund action, to wallet sessions only: others sign in again from the account menu.
  // Resolves to the account verified, which is the key the orders panel holds.
  const verifyAccount = async () => ((await (verifyWallet ?? connectFreighter)()) ? useAuthStore.getState().account?.id ?? null : null);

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
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Orders</h1>
            <p className="mt-2 text-slate-600 dark:text-slate-400">Sign in to see your orders.</p>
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
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Orders</h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Orders placed in your store.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StoreSwitcher accountId={ownerKey} stores={selected.stores} storeId={storeId} limit={selected.limit} limitMessage={selected.limitMessage} onSelect={selected.select}
                onCreated={(store) => router.push(ownerHref('/', store.id))} />
              <Link href={ownerHref('/', selected.requestedId)} className={buttonVariants({ variant: 'outline' })}>Back to builder</Link>
              <Button type="button" variant="outline" aria-expanded={showPaymentSettings} aria-controls="orders-payment-settings" onClick={() => setShowPaymentSettings(!showPaymentSettings)}>
                Payment settings
              </Button>
            </div>
          </div>
          {selected.notFound ? <StoreNotFound href="/orders" /> : selected.loadFailed ? <LoadFailed what="stores" message={selected.loadMessage} onRetry={selected.refresh} /> : <>
          <div id="orders-payment-settings" hidden={!showPaymentSettings}>
            <PaymentSettingsCard settings={paymentSettings.settings} isLoading={paymentSettings.isLoading} error={paymentSettings.error} hasWallet={publicKey !== null} onSave={paymentSettings.save} onHold={paymentSettings.saveHold} />
          </div>
          {orders.error && <p role="alert" className="mb-4 text-sm font-medium text-red-700 dark:text-red-400">{orders.error}</p>}
          <Suspense fallback={<div role="status" className="text-sm text-slate-600 dark:text-slate-400">Loading orders...</div>}>
            <OrdersList
              orders={orders.orders} isLoading={orders.isLoading} truncated={orders.truncated} onFulfill={orders.fulfill} onCancel={orders.cancel}
              publicKey={ownerKey} storeId={storeId} onIssueRead={orders.markIssueRead} onVerifyWallet={account?.method === 'WALLET' ? verifyAccount : undefined}
            />
          </Suspense>
          </>}
        </div>
      </main>
      <Toaster />
    </div>
  );
}
