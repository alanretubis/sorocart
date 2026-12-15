'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ownerFetch } from '@/lib/ownerFetch';

const FAILED = "Couldn't prepare your data. Please try again.";

// Downloads the account's data as one JSON file. Fetched first, so a page left open on another account is refused and a
// failure is shown here.
export function DownloadData({ accountId }: { accountId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await ownerFetch(accountId, '/api/account/export');
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(response.status < 500 && typeof data?.error === 'string' ? data.error : FAILED);
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `sorocart-data-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(FAILED);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="justify-self-start" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => { void download(); }}>
        {busy ? 'Preparing…' : 'Download my data'}
      </Button>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
    </>
  );
}
