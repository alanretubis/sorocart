'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SIGN_IN_AGAIN, type ManagedWalletView, type WithdrawalState, type WithdrawalView } from '@/lib/managedWallet/view';
import { ownerFetch } from '@/lib/ownerFetch';
import { explorerTxUrl } from '@/lib/stellar/explorer';

const PATH = '/api/account/managed-wallet/withdrawals';
const LOST = 'We could not confirm this withdrawal. Choose Send now again: it will not be sent twice.';
const STATES: Record<WithdrawalState, string> = { pending: 'On its way', done: 'Sent', failed: 'Not sent', unknown: 'Not confirmed. Contact support.' };
const note = 'text-xs text-slate-600 dark:text-slate-400';

type Draft = { assetCode: 'XLM' | 'USDC'; amount: string; destination: string };
const EMPTY: Draft = { assetCode: 'XLM', amount: '', destination: '' };

// The money in a wallet SoroCart created for the account: balance, withdrawing and past withdrawals. Shows nothing for a
// wallet the owner connected, whose own app does all this.
export function ManagedWallet({ accountId, google }: { accountId: string; google: boolean }) {
  const id = useId();
  const [wallet, setWallet] = useState<ManagedWalletView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Set while the owner reviews: the withdrawal's id, kept when it is sent again after a lost answer.
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signInAgain, setSignInAgain] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await ownerFetch(accountId, PATH, { cache: 'no-store' });
      const found = response.ok ? ((await response.json()) as { wallet: ManagedWalletView | null }).wallet : null;
      if (mounted.current && response.ok) setWallet(found);
    } catch { /* The address above still shows. */ }
  }, [accountId]);
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, [load]);

  const send = async () => {
    if (busy.current || !draft || !reviewing) return;
    busy.current = true;
    setSending(true); setError(null); setSignInAgain(false);
    try {
      const response = await ownerFetch(accountId, PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: reviewing, ...draft }) });
      const body = (await response.json()) as { withdrawal?: WithdrawalView; error?: string; code?: string };
      if (body.code === SIGN_IN_AGAIN) { setSignInAgain(true); setError(`${body.error}${google ? '' : ' Sign out, then sign in again.'}`); }
      else if (response.ok && body.withdrawal) {
        setReviewing(null);
        if (body.withdrawal.state === 'failed') setError('This withdrawal was refused and nothing was sent. Check the details and try again.');
        else { setDraft(null); setMessage('Your withdrawal is on its way.'); }
        await load();
      } else if (response.status < 500 || response.status === 502) setError(body.error ?? LOST);
      else setError(LOST);
    } catch { setError(LOST); }
    busy.current = false;
    setSending(false);
  };

  if (!wallet) return null;
  const { balances, available, withdrawals } = wallet;
  const change = (next: Partial<Draft>) => setDraft((now) => ({ ...(now ?? EMPTY), ...next }));
  return (
    <div className="grid gap-3">
      <p className={note}>SoroCart created this wallet, and our wallet provider keeps its key. It is on Stellar Testnet, so the money in it has no real value.</p>
      {balances && available ? (
        <>
          <ul aria-label="Balance" className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <li>{balances.XLM} XLM</li><li>{balances.USDC} USDC</li>
          </ul>
          {!draft && <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => { setDraft(EMPTY); setMessage(null); setError(null); }}>Withdraw</Button>}
        </>
      ) : <p className={note}>We could not load your balance. Your money is safe. Try again later.</p>}

      {draft && !reviewing && available && (
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); setError(null); setReviewing(crypto.randomUUID()); }}>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-asset`}>What to send</Label>
            <select id={`${id}-asset`} value={draft.assetCode} onChange={(event) => change({ assetCode: event.target.value as Draft['assetCode'] })}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="XLM">XLM</option><option value="USDC">USDC</option>
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-amount`}>Amount</Label>
            <Input id={`${id}-amount`} inputMode="decimal" autoComplete="off" required aria-describedby={`${id}-most`} value={draft.amount} onChange={(event) => change({ amount: event.target.value.trim() })} />
            <p id={`${id}-most`} className={note}>{`You can withdraw up to ${available[draft.assetCode]} ${draft.assetCode}.`}</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-to`}>Send to (Stellar address)</Label>
            <Input id={`${id}-to`} autoComplete="off" autoCapitalize="characters" spellCheck={false} required className="font-mono" aria-describedby={`${id}-memo`} value={draft.destination} onChange={(event) => change({ destination: event.target.value.trim() })} />
            <p id={`${id}-memo`} className={note}>Do not send to an exchange or any address that asks for a memo: we cannot add one, and the money could be lost.</p>
          </div>
          {error && <Alert variant="destructive">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">Review</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
          </div>
        </form>
      )}

      {draft && reviewing && (
        <div className="grid gap-3">
          <p className="break-words text-sm text-slate-900 dark:text-slate-100">Send {draft.amount} {draft.assetCode} to <span className="break-all font-mono">{draft.destination}</span>? This cannot be undone.</p>
          {error && <Alert variant="destructive">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            {signInAgain && google ? <a href="/api/auth/google/start?purpose=sign-in" className={buttonVariants({ size: 'sm' })}>Sign in again with Google</a>
              : <Button type="button" size="sm" disabled={sending} aria-busy={sending || undefined} onClick={() => { void send(); }}>{sending ? 'Sending...' : 'Send now'}</Button>}
            <Button type="button" size="sm" variant="outline" disabled={sending} onClick={() => { setReviewing(null); setError(null); setSignInAgain(false); }}>Back</Button>
          </div>
        </div>
      )}
      {message && <p role="status" className="text-sm text-slate-900 dark:text-slate-100">{message}</p>}

      {withdrawals.length > 0 && (
        <ul aria-label="Withdrawals" className="grid gap-2 text-sm text-slate-700 dark:text-slate-300">
          {withdrawals.map((w) => (
            <li key={w.id} className="grid gap-0.5 border-t border-slate-200 pt-2 dark:border-slate-700">
              <span><strong>{w.amount} {w.assetCode}</strong> · {STATES[w.state]} · {new Date(w.createdAt).toLocaleDateString()}</span>
              <span className="break-all font-mono text-xs">{w.destination}</span>
              {w.txHash && <a className="justify-self-start text-xs underline" href={explorerTxUrl('testnet', w.txHash)} target="_blank" rel="noopener noreferrer">View transaction<span className="sr-only"> for {w.amount} {w.assetCode}</span></a>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
