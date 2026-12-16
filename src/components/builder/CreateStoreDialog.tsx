'use client';

import { useId, useState, type FormEvent, type RefObject } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { handleCheckMessage, useHandleAvailability } from '@/hooks/useHandleAvailability';
import type { StoreSummary } from '@/hooks/useSelectedStore';
import { ownerFetch } from '@/lib/ownerFetch';
import { slugifyHandle } from '@/lib/stores/handle';
import { cn } from '@/lib/utils';

const MAX_NAME = 40;
const FALLBACK = "Couldn't create the store. Please try again.";

interface Props {
  // The account the store is created for: the one whose stores the page shows.
  accountId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (store: StoreSummary) => void;
  // Where focus goes when the dialog closes (the switcher), when it can take it.
  returnFocus?: RefObject<HTMLElement | null>;
}

function isSummary(data: unknown): data is StoreSummary {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return typeof d.id === 'string' && typeof d.handle === 'string' && typeof d.name === 'string';
}

// A new store: its name and address (suggested from the name until the owner edits it, checked as they
// type). It starts as an empty, unpublished draft; the builder then offers the template picker.
export function CreateStoreDialog({ accountId, open, onOpenChange, onCreated, returnFocus }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.current;
          if (!target?.isConnected || target.offsetParent === null) return;
          event.preventDefault();
          target.focus();
        }}>
        <DialogHeader>
          <DialogTitle>Create store</DialogTitle>
          <DialogDescription>It starts as an unpublished draft. You can change its address later.</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every opening starts from empty fields. */}
        {open && <CreateStoreForm accountId={accountId} onCreated={onCreated} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function CreateStoreForm({ accountId, onCreated, onCancel }: { accountId: string; onCreated: (store: StoreSummary) => void; onCancel: () => void }) {
  const nameId = useId();
  const handleId = useId();
  const statusId = useId();
  const [name, setName] = useState('');
  // The suggested address follows the name until the owner types their own.
  const [customHandle, setCustomHandle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const suggested = name.trim() ? slugifyHandle(name) : '';
  const handle = customHandle ?? suggested;
  const check = useHandleAvailability(accountId, handle);
  const message = handleCheckMessage(check);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) { setError('Enter a store name.'); return; }
    setBusy(true);
    setError(null);
    try {
      const chosen = handle.trim();
      const res = await ownerFetch(accountId, '/api/stores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // A blank address is left out, so the server suggests one from the name.
        body: JSON.stringify(chosen ? { name: trimmed, handle: chosen } : { name: trimmed }),
      });
      if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data: unknown = await res.json().catch(() => null);
      if (res.ok && isSummary(data)) { onCreated(data); return; }
      const serverError = typeof data === 'object' && data !== null ? (data as { error?: unknown }).error : null;
      setError(typeof serverError === 'string' && serverError ? serverError : FALLBACK);
    } catch {
      setError(FALLBACK);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <Label htmlFor={nameId}>Store name</Label>
        <Input id={nameId} value={name} maxLength={MAX_NAME} autoComplete="off" required className="mt-2"
          onChange={(event) => setName(event.target.value)} />
      </div>
      <div>
        <Label htmlFor={handleId}>Store address</Label>
        <div className="mt-2 flex items-center gap-1">
          <span aria-hidden="true" className="text-sm text-slate-600 dark:text-slate-400">/s/</span>
          <Input id={handleId} value={handle} maxLength={63} autoComplete="off" spellCheck={false} aria-describedby={statusId}
            onChange={(event) => setCustomHandle(event.target.value)} />
        </div>
        <p id={statusId} role="status" className={cn('mt-1 min-h-5 text-sm', check.state === 'unavailable' ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-400')}>
          {message}
        </p>
      </div>
      {error && <Alert variant="destructive">{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy || check.state === 'unavailable'}>{busy ? 'Creating…' : 'Create store'}</Button>
      </div>
    </form>
  );
}
