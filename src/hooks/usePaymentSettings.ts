import { useCallback, useEffect, useRef, useState } from 'react';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';

const LOAD_FAILED = "Couldn't load your payment settings.";

// `address` is null while the account has no wallet and no address was saved.
export interface PaymentSettings { address: string | null; isDefault: boolean; warnings: string[]; holdPayments?: boolean; holdingAvailable?: boolean }
export interface UsePaymentSettingsResult {
  settings: PaymentSettings | null;
  isLoading: boolean;
  error: string | null;
  // `null` goes back to the account's wallet. Rejects with the server's message when the address is refused.
  save: (address: string | null) => Promise<void>;
  // Holds new USDC payments until delivery is accepted, or stops holding them.
  saveHold: (on: boolean) => Promise<void>;
}

// The receiving address of one of the owner's stores (storeId; null means the first store). Call this once per
// page and pass the result down. `wallet` is the account's wallet (the default address), so linking one reloads.
export function usePaymentSettings(publicKey: string | null, storeId: string | null = null, wallet: string | null = null): UsePaymentSettingsResult {
  const scope = publicKey === null ? null : `${publicKey}|${storeId ?? ''}|${wallet ?? ''}`;
  const activeKey = useRef(scope);
  activeKey.current = scope;
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (account: string, owner: string) => {
    const res = await ownerFetch(account, storeId ? `/api/store/payment-settings?storeId=${encodeURIComponent(storeId)}` : '/api/store/payment-settings');
    if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
    const data = await res.json().catch(() => ({}));
    if (isAccountChanged(data)) throw new Error(ACCOUNT_CHANGED_MESSAGE);
    if (!res.ok || (data.address !== null && typeof data.address !== 'string')) throw new Error(LOAD_FAILED);
    return { address: data.address, isDefault: data.isDefault === true, warnings: Array.isArray(data.warnings) ? data.warnings.filter((w: unknown) => typeof w === 'string') : [], holdPayments: data.holdPayments === true, holdingAvailable: data.holdingAvailable === true } as PaymentSettings;
  }, [storeId]);

  useEffect(() => {
    setSettings(null); setError(null);
    if (!scope || publicKey === null) { setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true);
    load(publicKey, scope)
      .then((s) => { if (!cancelled) setSettings(s); })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error && e.message === ACCOUNT_CHANGED_MESSAGE ? e.message : LOAD_FAILED); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [publicKey, scope, load]);

  const change = async (body: { address: string | null } | { holdPayments: boolean }) => {
    if (!scope || publicKey === null || activeKey.current !== scope) return;
    const owner = scope;
    const res = await ownerFetch(publicKey, '/api/store/payment-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(storeId ? { ...body, storeId } : body),
    });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || ('address' in body ? 'Failed to save the address' : 'Failed to save this setting'));
    }
    // The warnings depend on the network, so read the settings again rather than guess them.
    try {
      const fresh = await load(publicKey, owner);
      if (activeKey.current === owner) setSettings(fresh);
    } catch {
      const data = await res.json().catch(() => null);
      void data;
    }
  };

  return { settings, isLoading, error, save: (address) => change({ address }), saveHold: (on) => change({ holdPayments: on }) };
}
