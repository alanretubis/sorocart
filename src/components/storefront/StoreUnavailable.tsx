import { STORE_UNAVAILABLE } from '@/lib/billing/unavailableCopy';
import { STORE_UNAVAILABLE_MARKER } from '@/pwa/storefront';

// What shoppers see for a store that is temporarily unavailable. Neutral on purpose: nothing about billing.
// The marker tells the service worker not to save this page as the store's offline copy.
export function StoreUnavailable() {
  return (
    <main {...{ [STORE_UNAVAILABLE_MARKER]: '' }} className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-center sm:p-8">
      <h1 className="max-w-md text-xl font-semibold text-slate-800 sm:text-2xl">{STORE_UNAVAILABLE}</h1>
    </main>
  );
}
