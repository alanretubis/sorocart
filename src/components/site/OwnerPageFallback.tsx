import { SiteHeader } from '@/components/site/SiteHeader';
import type { WalletState } from '@/components/site/WalletButton';

const noop = () => undefined;
const SIGNED_OUT: WalletState = { isConnected: false, publicKey: null, isLoading: false, error: null, onConnect: noop, onDisconnect: noop };

// What an owner page shows before it can read its URL (the Suspense fallback for useSearchParams): the same
// header and empty, busy main region as while the wallet session is being read.
export function OwnerPageFallback() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
      <SiteHeader wallet={SIGNED_OUT} ready={false} darkMode={false} onToggleDarkMode={noop} />
      <main id="main" tabIndex={-1} aria-busy="true" className="focus:outline-none" />
    </div>
  );
}
