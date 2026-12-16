'use client';

import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DELETE_WORD } from '@/lib/account/confirm';
import { WALLET_NOT_EMPTY } from '@/lib/managedWallet/view';

const FAILED = "Couldn't delete your account. Please try again.";

// Deletes an account after the person types the word. `request` sends the deletion; `onDeleted` runs once it succeeded.
// `children` says what goes and what stays.
export function DeleteAccount({ request, onDeleted, children }: {
  request: (body: { confirm: string; leaveMoney?: true }) => Promise<Response>; onDeleted: () => void; children: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A wallet SoroCart created still holds money: the owner can withdraw it, or choose to leave it.
  const [moneyLeft, setMoneyLeft] = useState(false);
  const [leaveMoney, setLeaveMoney] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (deleting || word !== DELETE_WORD) return;
    setDeleting(true);
    setError(null);
    try {
      const response = await request({ confirm: word, ...(leaveMoney ? { leaveMoney } : {}) });
      if (response.ok) { onDeleted(); return; }
      const data = await response.json().catch(() => null);
      if (data?.code === WALLET_NOT_EMPTY) setMoneyLeft(true);
      setError(response.status < 500 && typeof data?.error === 'string' ? data.error : FAILED);
    } catch {
      setError(FAILED);
    }
    setDeleting(false);
  };

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" className="justify-self-start border-red-300 bg-white text-red-700 hover:bg-red-50 hover:text-red-700"
        onClick={() => setOpen(true)}>Delete account</Button>
    );
  }
  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="grid gap-2 text-sm">{children}</div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-word`}>{`Type ${DELETE_WORD} to confirm`}</Label>
        <Input id={`${id}-word`} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} value={word} disabled={deleting}
          onChange={(event) => setWord(event.target.value)} />
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
      {moneyLeft && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={leaveMoney} disabled={deleting} onChange={(event) => setLeaveMoney(event.target.checked)} />
          Delete anyway. I give up the money left in this wallet, and nobody can get it back.
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" size="sm" className="bg-red-700 text-white hover:bg-red-800" disabled={deleting || word !== DELETE_WORD} aria-busy={deleting || undefined}>
          {deleting ? 'Deleting…' : 'Delete my account'}
        </Button>
        <Button type="button" variant="outline" size="sm" className="border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900" disabled={deleting}
          onClick={() => { setOpen(false); setWord(''); setError(null); setMoneyLeft(false); setLeaveMoney(false); }}>Cancel</Button>
      </div>
    </form>
  );
}
