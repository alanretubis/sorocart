'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type Applied = { code: string; subtotal: string; discount: string; total: string; assetCode: string };

type Props = { publicKey: string; applied: Applied | null; onChange: (applied: Applied | null) => void };

const FALLBACK = "We couldn't check that code. Please try again.";

function isApplied(data: unknown): data is Applied {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return ['code', 'subtotal', 'discount', 'total', 'assetCode'].every((k) => typeof d[k] === 'string');
}

// A form-like group (not a <form>, so it can sit inside the checkout form): Enter applies the code.
export function DiscountField({ publicKey, applied, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The input and Apply give way to the applied row (and back), so focus is moved to the control that takes over.
  const input = useRef<HTMLInputElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const [focusNext, setFocusNext] = useState<'remove' | 'input' | null>(null);
  const [announced, setAnnounced] = useState(false);
  useEffect(() => {
    if (!focusNext) return;
    (focusNext === 'remove' ? remove : input).current?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const apply = async () => {
    if (busy) return;
    const code = text.trim();
    if (!code) { setError('Enter a discount code.'); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/shopper/discount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: publicKey, code }),
      });
      const data: unknown = await res.json().catch(() => ({}));
      if (res.ok && isApplied(data)) {
        setText('');
        onChange(data);
        setAnnounced(true);
        setFocusNext('remove');
      } else {
        const message = typeof data === 'object' && data !== null && typeof (data as { error?: unknown }).error === 'string' ? (data as { error: string }).error : FALLBACK;
        setError(message);
      }
    } catch {
      setError(FALLBACK);
    } finally {
      setBusy(false);
    }
  };

  const errorId = `${id}-error`;
  // The live region is one stable node (same wrapper, same position) so only its text changes between states.
  return (
    <div>
      <p role="status" className="sr-only">{applied && announced ? `Discount (${applied.code}) applied. Total: ${applied.total} ${applied.assetCode}` : ''}</p>
      {applied ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-green-800">
          <span className="min-w-0 [overflow-wrap:anywhere] font-medium">{`Discount (${applied.code})`}</span>
          <span className="flex items-center gap-3">
            <span className="break-words">{`−${applied.discount} ${applied.assetCode}`}</span>
            <Button ref={remove} type="button" variant="link" size="sm" className="h-auto p-0 font-medium text-green-800 underline" onClick={() => { setError(null); setAnnounced(false); onChange(null); setFocusNext('input'); }}>Remove</Button>
          </span>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-1">
          <Label htmlFor={`${id}-code`}>Discount code</Label>
          <div className="flex gap-2">
            <Input
              className="min-w-0"
              ref={input}
              id={`${id}-code`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={40}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
            />
            <Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={() => { void apply(); }}>Apply</Button>
          </div>
          {error && <p id={errorId} role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
}
