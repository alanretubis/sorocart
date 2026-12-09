'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { useAuthHydrated } from '@/hooks/useAuthHydrated';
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
export default function OrdersPage() {
  const { publicKey, isConnected } = useAuthStore();
  const [darkMode, setDarkMode] = useState(false);
  const [showPaymentSettings, setShowPaymentSettings] = useState(false);

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark'); else root.classList.remove('dark');
  }, [darkMode]);

  const storageReady = useAuthHydrated();
  const { connectFreighter, connectWallet, wallets, verifyWallet, handleDisconnect, isLoading, error, sessionReady, needsVerification } = useStellarWallet(storageReady);
  const hydrated = storageReady && sessionReady;
  const wallet: WalletState = {
    isConnected, publicKey, isLoading, error,
    onConnect: connectFreighter,
    choices: wallets?.map((name) => ({ name, select: () => { void connectWallet(name); } })),
    onVerify: verifyWallet,
    onDisconnect: () => { void handleDisconnect(); },
    needsVerification,
  };

  const orders = useOrders(hydrated && isConnected ? publicKey : null);
  const paymentSettings = usePaymentSettings(hydrated && isConnected ? publicKey : null);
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
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Orders</h1>
            <p className="mt-2 text-slate-600 dark:text-slate-400">Connect your wallet to see your orders.</p>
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
            <div className="flex flex-wrap gap-2">
              <Link href="/" className={buttonVariants({ variant: 'outline' })}>Back to builder</Link>
              <Button type="button" variant="outline" aria-expanded={showPaymentSettings} aria-controls="orders-payment-settings" onClick={() => setShowPaymentSettings(!showPaymentSettings)}>
                Payment settings
              </Button>
            </div>
          </div>
          <div id="orders-payment-settings" hidden={!showPaymentSettings}>
            <PaymentSettingsCard settings={paymentSettings.settings} isLoading={paymentSettings.isLoading} error={paymentSettings.error} onSave={paymentSettings.save} />
          </div>
          {orders.error && <p role="alert" className="mb-4 text-sm font-medium text-red-700 dark:text-red-400">{orders.error}</p>}
          <Suspense fallback={<div role="status" className="text-sm text-slate-600 dark:text-slate-400">Loading orders...</div>}>
            <OrdersList
              orders={orders.orders} isLoading={orders.isLoading} truncated={orders.truncated} onFulfill={orders.fulfill} onCancel={orders.cancel}
              publicKey={publicKey} onIssueRead={orders.markIssueRead} onVerifyWallet={verifyWallet ?? connectFreighter}
            />
          </Suspense>
        </div>
      </main>
      <Toaster />
    </div>
  );
}
