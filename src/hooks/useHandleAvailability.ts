'use client';

import { useEffect, useState } from 'react';
import { normalizeHandle } from '@/lib/stores/handle';

export type HandleCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; handle: string }
  | { state: 'unavailable'; error: string }
  | { state: 'failed' };

const DELAY_MS = 300;

// Whether the signed-in owner can use `handle`, checked against the server a moment after typing stops.
// With `storeId`, that store's own current and old handles count as available to it. Idle while `skip`
// or the field is empty.
export function useHandleAvailability(handle: string, { storeId = null, skip = false }: { storeId?: string | null; skip?: boolean } = {}): HandleCheck {
  const normalized = normalizeHandle(handle);
  const key = `${storeId ?? ''}|${normalized}`;
  const [result, setResult] = useState<{ key: string; check: HandleCheck } | null>(null);

  useEffect(() => {
    if (skip || !normalized) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      let check: HandleCheck;
      try {
        const query = new URLSearchParams({ handle: normalized });
        if (storeId) query.set('storeId', storeId);
        const res = await fetch(`/api/stores/handle?${query.toString()}`, { cache: 'no-store' });
        if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
        const data: unknown = await res.json().catch(() => null);
        const body = (typeof data === 'object' && data !== null ? data : {}) as { available?: unknown; handle?: unknown; error?: unknown };
        if (!res.ok || typeof body.available !== 'boolean') check = { state: 'failed' };
        else if (body.available) check = { state: 'available', handle: typeof body.handle === 'string' ? body.handle : normalized };
        else check = { state: 'unavailable', error: typeof body.error === 'string' && body.error ? body.error : 'That handle is taken.' };
      } catch {
        check = { state: 'failed' };
      }
      if (!cancelled) setResult({ key, check });
    }, DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, normalized, storeId, skip]);

  if (skip || !normalized) return { state: 'idle' };
  return result?.key === key ? result.check : { state: 'checking' };
}

// The line shown under a handle field for a check.
export function handleCheckMessage(check: HandleCheck): string {
  switch (check.state) {
    case 'checking': return 'Checking…';
    case 'available': return `/s/${check.handle} is available.`;
    case 'unavailable': return check.error;
    case 'failed': return "Couldn't check this address right now.";
    default: return '';
  }
}
