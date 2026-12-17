'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { WalletChooser } from '@/components/site/WalletChooser';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAvailableWallets } from '@/hooks/useAvailableWallets';
import { signCashOut } from '@/lib/gaian/browser';
import { fiat, SAMPLE_CODE, type CashOutQuote, type CashOutState, type CashOutView, type PreparedCashOut } from '@/lib/gaian/view';
import { ownerFetch } from '@/lib/ownerFetch';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import type { StellarWallet } from '@/lib/stellar/wallets';

const PATH = '/api/account/cash-out';
const LOST = 'We could not confirm that. Check the list below before trying again.';
const STATES: Record<CashOutState, string> = { sent: 'On its way', paid: 'Paid to the bank', failed: 'The bank was not paid. Contact support.', 'not-sent': 'Not sent' };
const note = 'text-xs text-slate-600 dark:text-slate-400';
const bankOf = (c: { bankName: string | null; accountEnd: string | null }) => [c.bankName, c.accountEnd && `account ending ${c.accountEnd}`].filter(Boolean).join(', ') || 'the bank account in your code';

// Turns USDC from the owner's own wallet into money in a bank. Shows nothing where that is not set up.
export function CashOut({ accountId, children }: { accountId: string; children: (content: React.ReactNode) => React.ReactNode }) {
  const id = useId();
  const wallets = useAvailableWallets();
  const [past, setPast] = useState<CashOutView[] | null>(null);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<CashOutQuote | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const working = useRef(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await ownerFetch(accountId, PATH, { cache: 'no-store' });
      const body = (await response.json()) as { available?: boolean; cashOuts: CashOutView[] };
      if (mounted.current && response.ok && body.available) setPast(body.cashOuts);
    } catch { /* Cashing out is simply not offered now. */ }
  }, [accountId]);
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, [load]);

  async function ask<T>(body: object): Promise<T> {
    let response: Response, data: T & { error?: string };
    try {
      response = await ownerFetch(accountId, PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      data = (await response.json()) as T & { error?: string };
    } catch { throw new Error(LOST); }
    if (!response.ok) throw new Error(data.error || LOST);
    return data;
  }
  async function run(label: string, work: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(label); setError(null); setMessage(null);
    try { await work(); } catch (problem) { setError(problem instanceof Error ? problem.message : LOST); }
    working.current = false;
    setBusy(null);
  }
  const getQuote = () => run('Getting your offer…', async () => setQuote((await ask<{ quote: CashOutQuote }>({ action: 'quote', code, amount })).quote));
  const confirm = (wallet: StellarWallet) => run(`Waiting for ${wallet}…`, async () => {
    if (!quote) return;
    // An offer is used up once it is prepared, so whatever happens next starts from a new one.
    setQuote(null);
    const { prepared } = await ask<{ prepared: PreparedCashOut }>({ action: 'prepare', id: quote.id });
    const transaction = await signCashOut(prepared, quote, wallet);
    setBusy('Sending… This can take up to a minute.');
    // The list is brought up to date first, so the result never shows next to "Sending…".
    const { cashOut } = await ask<{ cashOut: CashOutView }>({ action: 'send', id: quote.id, transaction }).finally(load);
    setBusy(null);
    if (cashOut.state === 'failed' || cashOut.state === 'not-sent') { setError(STATES[cashOut.state]); return; }
    setOpen(false); setCode(''); setAmount('');
    setMessage(cashOut.state === 'paid' ? `${fiat(cashOut.fiatAmount, cashOut.fiatCurrency)} was paid to ${bankOf(cashOut)}.` : 'Your cash-out is on its way to the bank.');
  });

  if (!past) return null;
  return children(
    <div className="grid gap-3">
      <p className={note}>Turn USDC in your wallet into money in a bank. <strong>This is a test:</strong> it uses Stellar Testnet and a made-up identity, and no real bank is paid.</p>
      {!open && <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => { setOpen(true); setMessage(null); setError(null); }}>Cash out to a bank</Button>}
      {open && !quote && (
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void getQuote(); }}>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-code`}>Text of the bank QR code</Label>
            <Input id={`${id}-code`} required maxLength={1000} autoComplete="off" spellCheck={false} className="font-mono" aria-describedby={`${id}-about`} value={code} onChange={(event) => setCode(event.target.value)} />
            <p id={`${id}-about`} className={note}>Use a test code, not your real one. It goes to Gaian, the payout service.</p>
            <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setCode(SAMPLE_CODE)}>Use a sample code (Vietnam)</Button>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-amount`}>Amount the bank receives</Label>
            <Input id={`${id}-amount`} required inputMode="decimal" autoComplete="off" aria-describedby={`${id}-currency`} value={amount} onChange={(event) => setAmount(event.target.value.trim())} />
            <p id={`${id}-currency`} className={note}>{code === SAMPLE_CODE ? 'In Vietnamese dong, for example 130000.' : "In the code's own currency."}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy !== null} aria-busy={busy !== null}>See what it costs</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
          </div>
        </form>
      )}
      {open && quote && (
        <div className="grid gap-3 text-sm text-slate-900 dark:text-slate-100">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 break-words">
            <dt>You pay</dt><dd className="font-semibold">{quote.amount} USDC</dd>
            <dt>Fee, included</dt><dd>{`about $${quote.fee}`}</dd>
            <dt>Bank receives</dt><dd className="font-semibold">{fiat(quote.fiatAmount, quote.fiatCurrency)}</dd>
            <dt>Paid to</dt><dd>{[quote.accountName, bankOf(quote)].filter(Boolean).join(' · ')}</dd>
          </dl>
          <p className={note}>{`This offer ends at ${new Date(quote.expiresAt).toLocaleTimeString()}. A cash-out cannot be undone.`}</p>
          <div className="flex flex-wrap gap-2">
            <WalletChooser wallets={wallets.map((name) => ({ name, select: () => { void confirm(name); } }))} purpose="pay">
              <Button type="button" size="sm" disabled={busy !== null} onClick={wallets.length > 1 ? undefined : () => { void confirm('Varial'); }}>Pay with wallet</Button>
            </WalletChooser>
            <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => { setQuote(null); setError(null); }}>Back</Button>
          </div>
        </div>
      )}
      {busy && <p role="status" className={note}>{busy}</p>}
      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <p role="status" className="text-sm text-slate-900 dark:text-slate-100">{message}</p>}
      {past.length > 0 && (
        <ul aria-label="Cash-outs" className="grid gap-2 text-sm text-slate-700 dark:text-slate-300">
          {past.map((c) => (
            <li key={c.id} className="grid gap-0.5 border-t border-slate-200 pt-2 dark:border-slate-700">
              <span><strong>{fiat(c.fiatAmount, c.fiatCurrency)}</strong> · {STATES[c.state]} · {new Date(c.createdAt).toLocaleDateString()}</span>
              <span className="text-xs">{`${c.amount} USDC to ${bankOf(c)}`}</span>
              {c.txHash && <a className="justify-self-start text-xs underline" href={explorerTxUrl('testnet', c.txHash)} target="_blank" rel="noopener noreferrer">View transaction<span className="sr-only"> for {fiat(c.fiatAmount, c.fiatCurrency)}</span></a>}
            </li>
          ))}
        </ul>
      )}
    </div>,
  );
}
