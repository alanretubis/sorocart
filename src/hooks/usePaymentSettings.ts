import { useCallback, useEffect, useRef, useState } from 'react';

export interface PaymentSettings { address: string; isDefault: boolean; warnings: string[] }
export interface UsePaymentSettingsResult {
  settings: PaymentSettings | null;
  isLoading: boolean;
  error: string | null;
  // `null` goes back to the sign-in wallet. Rejects with the server's message when the address is refused.
  save: (address: string | null) => Promise<void>;
}

// The receiving address of one of the owner's stores (storeId; null means the first store). Call this once per
// page and pass the result down.
export function usePaymentSettings(publicKey: string | null, storeId: string | null = null): UsePaymentSettingsResult {
  const scope = publicKey === null ? null : `${publicKey}|${storeId ?? ''}`;
  const activeKey = useRef(scope);
  activeKey.current = scope;
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (owner: string) => {
    const res = await fetch(storeId ? `/api/store/payment-settings?storeId=${encodeURIComponent(storeId)}` : '/api/store/payment-settings');
    if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data.address !== 'string') throw new Error('load failed');
    return { address: data.address, isDefault: data.isDefault === true, warnings: Array.isArray(data.warnings) ? data.warnings.filter((w: unknown) => typeof w === 'string') : [] } as PaymentSettings;
  }, [storeId]);

  useEffect(() => {
    setSettings(null); setError(null);
    if (!scope) { setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true);
    load(scope)
      .then((s) => { if (!cancelled) setSettings(s); })
      .catch(() => { if (!cancelled) setError("Couldn't load your payment settings."); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [scope, load]);

  const save = async (address: string | null) => {
    if (!scope || activeKey.current !== scope) return;
    const owner = scope;
    const res = await fetch('/api/store/payment-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(storeId ? { address, storeId } : { address }),
    });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to save the address');
    }
    // The warnings depend on the network, so read the settings again rather than guess them.
    try {
      const fresh = await load(owner);
      if (activeKey.current === owner) setSettings(fresh);
    } catch {
      const data = await res.json().catch(() => null);
      void data;
    }
  };

  return { settings, isLoading, error, save };
}
