'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { handleCheckMessage, useHandleAvailability } from '@/hooks/useHandleAvailability';
import type { StoreSummary } from '@/hooks/useSelectedStore';
import { ownerFetch } from '@/lib/ownerFetch';
import { normalizeHandle } from '@/lib/stores/handle';
import { cn } from '@/lib/utils';

const SAVED = 'Address saved. Links to your old address keep working.';
const FALLBACK = "Couldn't save the address. Please try again.";

interface Props {
  // The account the store belongs to.
  accountId: string;
  // The store being edited; null while it has not been saved yet (it gets an address on its first save).
  store: StoreSummary | null;
  onRenamed: (handle: string) => void;
}

// The store's address (/s/{handle}). Saved on its own, straight away, not with the draft: the old address
// keeps working and redirects to the new one.
export function StoreAddressField({ accountId, store, onRenamed }: Props) {
  return (
    <Card className="p-6">
      {store ? <AddressForm key={store.id} accountId={accountId} store={store} onRenamed={onRenamed} /> : (
        <>
          <h3 className="font-semibold">Store address</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Your store gets its address when you first save it.</p>
        </>
      )}
    </Card>
  );
}

function AddressForm({ accountId, store, onRenamed }: { accountId: string; store: StoreSummary; onRenamed: (handle: string) => void }) {
  const inputId = useId();
  const statusId = useId();
  const [value, setValue] = useState(store.handle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const unchanged = normalizeHandle(value) === store.handle;
  const check = useHandleAvailability(accountId, value, { storeId: store.id, skip: unchanged });
  const message = error ?? notice ?? (unchanged ? `Shoppers find your store at /s/${store.handle}.` : handleCheckMessage(check));
  const bad = error !== null || check.state === 'unavailable';

  const save = async () => {
    if (busy || unchanged) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await ownerFetch(accountId, `/api/stores/${encodeURIComponent(store.id)}/handle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: normalizeHandle(value) }),
      });
      if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data: unknown = await res.json().catch(() => null);
      const body = (typeof data === 'object' && data !== null ? data : {}) as { handle?: unknown; error?: unknown };
      if (res.ok && typeof body.handle === 'string') {
        setValue(body.handle);
        setNotice(SAVED);
        onRenamed(body.handle);
        return;
      }
      setError(typeof body.error === 'string' && body.error ? body.error : FALLBACK);
    } catch {
      setError(FALLBACK);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Label htmlFor={inputId}>Store address</Label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span aria-hidden="true" className="text-sm text-slate-600 dark:text-slate-400">/s/</span>
        <Input id={inputId} value={value} maxLength={63} autoComplete="off" spellCheck={false} aria-describedby={statusId}
          className="min-w-0 flex-1" onChange={(event) => { setValue(event.target.value); setError(null); setNotice(null); }} />
        <Button type="button" variant="outline" disabled={busy || unchanged || check.state !== 'available'} onClick={() => { void save(); }}>
          {busy ? 'Saving…' : 'Save address'}
        </Button>
      </div>
      <p id={statusId} role="status" className={cn('mt-1 min-h-5 text-sm', bad ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-400')}>
        {message}
      </p>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">You can change it up to 3 times in 30 days. Old addresses keep working.</p>
    </>
  );
}
