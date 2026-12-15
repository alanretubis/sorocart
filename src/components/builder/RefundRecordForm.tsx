'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RefundRecords } from '@/components/storefront/RefundRecords';
import { ownerFetch } from '@/lib/ownerFetch';
import { isTransactionHash, refundAmountProblem } from '@/lib/refunds/amount';
import { paymentLabel, type RefundDetails, type RefundSummary } from '@/lib/refunds/types';

// slate-500: at least 3:1 against the white field and the slate-50 card (WCAG 1.4.11).
const FIELD = 'border-slate-500 bg-white text-slate-900';
const NOT_VERIFIED = 'Refund not verified yet. Check the existing transaction before sending again.';

/** What the owner typed for one payment. Kept until it is recorded: money may already have been sent. */
export interface RefundDraft { amount: string; txHash: string; confirmed: boolean }
const EMPTY: RefundDraft = { amount: '', txHash: '', confirmed: false };
type Problem = { message: string; field?: 'amount' | 'hash'; verify?: boolean };
type Focus = 'amount' | 'hash' | 'checklist' | 'records' | 'alert' | 'prepare';
// Nothing is left to return on a fully refunded payment, so it is never offered.
const due = (summary?: RefundSummary) => (summary?.payments ?? []).filter((p) => p.state !== 'FULL');

function CopyDetail({ label, value }: { label: string; value: string }) {
  const [message, setMessage] = useState('');
  return <div className="flex min-w-0 flex-wrap items-center gap-2"><span className="min-w-0 [overflow-wrap:anywhere]">{value}</span><Button type="button" size="sm" variant="outline" aria-label={`Copy refund ${label}`} onClick={() => {
    // Missing outside secure contexts (plain HTTP on a LAN address).
    if (!navigator.clipboard) { setMessage('Copy unavailable. Select the text instead.'); return; }
    void navigator.clipboard.writeText(value).then(() => setMessage('Copied')).catch(() => setMessage('Copy unavailable. Select the text instead.'));
  }}>Copy</Button><span role="status">{message}</span></div>;
}

// Records a refund the owner sends themselves, in this order: choose the payment, enter and check the amount,
// follow the wallet checklist, then paste the transaction hash. The amount is checked before money can move.
export function RefundRecordForm({ publicKey, storeId = null, number, initial, onRecorded, drafts, onVerifyWallet }: {
  // publicKey: the signed-in account (its id), the key of everything held here.
  // storeId: the order's store (null: the owner's first store). Order numbers repeat across stores.
  publicKey: string | null; storeId?: string | null; number: number; initial?: RefundSummary; onRecorded: (summary: RefundSummary) => void;
  /** Held by the page, so a draft survives this card being filtered out. Keys include the account. */
  drafts?: Map<string, RefundDraft>;
  /** Signs the owner in again after their session expired. Resolves to the verified account, or null. */
  onVerifyWallet?: () => Promise<string | null>;
}) {
  const id = useId();
  const own = useRef(new Map<string, RefundDraft>());
  const store = drafts ?? own.current;
  const draftKey = (payment: string) => `${publicKey}:${storeId ? `${storeId}:` : ''}${number}:${payment}`;
  const [open, setOpen] = useState(false);
  const [hash, setHash] = useState(due(initial)[0]?.hash ?? '');
  const [details, setDetails] = useState<RefundDetails | null>(null);
  const [draft, setDraft] = useState<RefundDraft>(() => store.get(draftKey(due(initial)[0]?.hash ?? '')) ?? EMPTY);
  const [summary, setSummary] = useState(initial);
  const [busy, setBusy] = useState<'prepare' | 'record' | 'verify' | null>(null);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [focusNext, setFocusNext] = useState<Focus | null>(null);
  const active = useRef(publicKey);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const hashRef = useRef<HTMLInputElement>(null);
  const checklistRef = useRef<HTMLHeadingElement>(null);
  const recordsRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const prepareRef = useRef<HTMLButtonElement>(null);
  active.current = publicKey;
  useEffect(() => { setSummary(initial); }, [initial]);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    const first = due(initial)[0]?.hash ?? '';
    generation.current++; inFlight.current = false;
    setOpen(false); setDetails(null); setProblem(null); setMessage(''); setBusy(null); setSummary(initial); setHash(first);
    setDraft(store.get(draftKey(first)) ?? EMPTY);
  }, [publicKey, number]); // eslint-disable-line react-hooks/exhaustive-deps
  // Moves off a payment once it is fully refunded, here or in another tab.
  useEffect(() => {
    const left = due(summary);
    const next = left[0]?.hash ?? '';
    if (next === hash || left.some((p) => p.hash === hash)) return;
    if (inFlight.current) { generation.current++; inFlight.current = false; setBusy(null); setMessage(''); }
    setHash(next); setDetails(null); setProblem(null); setDraft(store.get(draftKey(next)) ?? EMPTY);
  }, [summary]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusNext || busy) return;
    ({ amount: amountRef, hash: hashRef, checklist: checklistRef, records: recordsRef, alert: errorRef, prepare: prepareRef })[focusNext].current?.focus();
    setFocusNext(null);
  }, [focusNext, busy]);

  const change = (next: Partial<RefundDraft>) => {
    const value = { ...draft, ...next };
    setDraft(value);
    store.set(draftKey(hash), value);
  };
  const fail = (next: Problem) => { setProblem(next); setFocusNext(next.field ?? 'alert'); };

  const post = async (kind: 'prepare' | 'record') => {
    if (inFlight.current || !publicKey) return;
    inFlight.current = true; setBusy(kind); setProblem(null);
    setMessage(kind === 'prepare' ? 'Preparing refund details…' : 'Verifying the refund transaction…');
    const key = publicKey; const seq = generation.current;
    const current = () => key === active.current && seq === generation.current;
    let done = '';
    try {
      const response = await ownerFetch(key, `/api/store/orders/${number}/refunds${kind === 'prepare' ? '/prepare' : ''}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(kind === 'prepare' ? { originalPaymentTxHash: hash } : { originalPaymentTxHash: hash, amount: draft.amount.trim(), txHash: draft.txHash.trim() }),
          ...(storeId ? { storeId } : {}),
        }),
      });
      if (!current()) return;
      if (response.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await response.json();
      if (!current()) return;
      if (!response.ok) { fail({ message: typeof data.error === 'string' ? data.error : NOT_VERIFIED, verify: response.status === 401 }); return; }
      if (kind === 'prepare') {
        setDetails(data.details);
        done = 'Refund details ready.';
        // The balance may have shrunk since the amount was confirmed, for example in another tab.
        const confirmed = draft.confirmed && !refundAmountProblem(draft.amount, data.details.remaining, data.details.assetCode);
        if (draft.confirmed && !confirmed) change({ confirmed });
        setFocusNext(confirmed ? 'checklist' : 'amount');
      } else {
        store.delete(draftKey(hash));
        setSummary(data.refunds); onRecorded(data.refunds); setDetails(null); setDraft(EMPTY);
        done = 'Refund transaction verified and recorded.';
        setFocusNext('records');
      }
    } catch {
      if (current()) fail({ message: NOT_VERIFIED });
    } finally {
      if (current()) { inFlight.current = false; setBusy(null); setMessage(done); }
    }
  };
  const verifyWallet = async () => {
    if (inFlight.current || !onVerifyWallet) return;
    inFlight.current = true; setBusy('verify'); setMessage('Waiting for your wallet…');
    const key = publicKey; const seq = generation.current;
    const verified = await onVerifyWallet().catch(() => null);
    // Another account starts this form over, so only the same one may carry on.
    if (key !== active.current || seq !== generation.current) return;
    inFlight.current = false; setBusy(null);
    if (verified === null) { setMessage(''); fail({ message: 'Your wallet was not verified. Nothing you entered was lost. Try again.', verify: true }); return; }
    if (verified !== key) return;
    setProblem(null); setMessage('Wallet verified. Continue where you left off.');
    setFocusNext(!details ? 'prepare' : draft.confirmed ? 'hash' : 'amount');
  };
  const confirmAmount = () => {
    if (!details) return;
    const found = refundAmountProblem(draft.amount.trim(), details.remaining, details.assetCode);
    if (found) { fail({ message: found, field: 'amount' }); return; }
    setProblem(null); change({ amount: draft.amount.trim(), confirmed: true }); setFocusNext('checklist');
  };
  const record = () => {
    if (!isTransactionHash(draft.txHash.trim())) { fail({ message: 'Enter the 64-character transaction hash of the refund you sent.', field: 'hash' }); return; }
    void post('record');
  };
  const invalid = (field: Problem['field']) => (problem?.field === field ? true : undefined);
  const describe = (field: Problem['field'], hint: string) => (problem?.field === field ? `${id}-error ${hint}` : hint);
  const payments = due(summary);
  const allRefunded = payments.length === 0 && (summary?.payments.length ?? 0) > 0;
  const refundable = details !== null && details.remaining !== '0.00';

  return (
    <section id={`refunds-${number}`} aria-labelledby={`${id}-heading`} className="mt-4 min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-900">
      <h3 id={`${id}-heading`} ref={recordsRef} tabIndex={-1} className="font-semibold">Refund records</h3>
      <RefundRecords summary={summary} />
      <p role="status" className="mt-2 text-sm">{message}</p>
      {allRefunded
        ? <p className="mt-2 text-sm font-medium">Fully refunded. There is nothing left to return.</p>
        : <Button type="button" size="sm" variant="outline" className="mt-2" aria-expanded={open} aria-controls={`${id}-form`} onClick={() => setOpen(!open)}>{open ? 'Hide refund form' : 'Record a refund'}</Button>}
      <div id={`${id}-form`} hidden={!open || allRefunded}>
        <p className="mt-3 text-sm font-medium">Send the refund in your wallet. SoroCart does not send it.</p>
        <p className="mt-2 text-sm">Already sent it? Do not send it again. Enter the amount you sent, then paste its transaction hash.</p>
        <div className="mt-3 flex flex-col gap-2">
          <Label htmlFor={`${id}-payment`}>Payment to refund</Label>
          <Select value={hash} disabled={busy !== null} onValueChange={(value) => { setHash(value); setDetails(null); setDraft(store.get(draftKey(value)) ?? EMPTY); setProblem(null); setMessage(''); }}>
            <SelectTrigger id={`${id}-payment`} className={`${FIELD} min-w-0 [&>span]:truncate`}><SelectValue placeholder="Choose a payment" /></SelectTrigger>
            <SelectContent className="motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none">{payments.map((p) => <SelectItem key={p.hash} value={p.hash}>{paymentLabel(p)}</SelectItem>)}</SelectContent>
          </Select>
          <Button ref={prepareRef} type="button" size="sm" variant={details ? 'outline' : 'default'} className="self-start" disabled={busy !== null || !hash} aria-busy={busy === 'prepare' || undefined} onClick={() => { void post('prepare'); }}>{busy === 'prepare' ? 'Preparing…' : 'Prepare refund details'}</Button>
        </div>
        {details && (
          <dl className="mt-3 grid gap-2 text-sm">
            <dt className="font-medium">Original payment</dt><dd>{`${details.originalAmount} ${details.assetCode}`}</dd>
            <dt className="font-medium">Already refunded / remaining</dt><dd>{`${details.refunded} / ${details.remaining} ${details.assetCode}`}</dd>
          </dl>
        )}
        {details && refundable && !draft.confirmed && (
          <form noValidate className="mt-3 flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); confirmAmount(); }}>
            <Label htmlFor={`${id}-amount`}>Refund amount ({details.assetCode})</Label>
            <Input ref={amountRef} id={`${id}-amount`} className={FIELD} required inputMode="decimal" autoComplete="off" value={draft.amount} onChange={(event) => change({ amount: event.target.value })} disabled={busy !== null} aria-invalid={invalid('amount')} aria-describedby={describe('amount', `${id}-amount-hint`)} />
            <p id={`${id}-amount-hint`} className="text-sm">{`Up to ${details.remaining} ${details.assetCode}.`}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={busy !== null}>Continue to wallet checklist</Button>
              <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => { setProblem(null); change({ amount: details.remaining }); setFocusNext('amount'); }}>Use full remaining amount</Button>
            </div>
          </form>
        )}
        {details && refundable && draft.confirmed && (
          <div className="mt-3 min-w-0">
            <h4 ref={checklistRef} tabIndex={-1} className="text-sm font-semibold">Wallet checklist</h4>
            <p className="mt-1 text-sm">Match every detail in your wallet before you send. A sent payment cannot be undone.</p>
            <dl className="mt-2 grid gap-2 text-sm">
              <dt className="font-medium">Amount to send</dt>
              <dd className="flex flex-wrap items-center gap-2"><span className="font-semibold">{`${draft.amount} ${details.assetCode}`}</span><Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => { setProblem(null); change({ confirmed: false }); setFocusNext('amount'); }}>Change amount</Button></dd>
              <dt className="font-medium">Network</dt><dd>Stellar Testnet</dd>
              <dt className="font-medium">Send from</dt><dd><CopyDetail label="sending address" value={details.fromAddress} /></dd>
              <dt className="font-medium">Return to original sending wallet</dt><dd><CopyDetail label="return address" value={details.toAddress} /></dd>
              {details.assetIssuer && <><dt className="font-medium">Asset issuer</dt><dd><CopyDetail label="asset issuer" value={details.assetIssuer} /></dd></>}
              <dt className="font-medium">Memo (text, include exactly)</dt><dd><CopyDetail label="memo" value={details.memo} /></dd>
            </dl>
            <p className="mt-2 text-sm">Only plain XLM/USDC payments between original classic accounts with the order memo can be verified. Confirm the shopper controls the original sending wallet. Do not send to a pooled exchange or custodial address without arranging the return with its provider.</p>
            <form noValidate className="mt-3 flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); record(); }}>
              <Label htmlFor={`${id}-hash`}>Refund transaction hash (after sending)</Label>
              <Input ref={hashRef} id={`${id}-hash`} className={FIELD} required autoCapitalize="none" autoComplete="off" spellCheck={false} value={draft.txHash} onChange={(event) => change({ txHash: event.target.value })} disabled={busy !== null} aria-invalid={invalid('hash')} aria-describedby={describe('hash', `${id}-warning`)} />
              <p id={`${id}-warning`} className="text-sm">If verification fails, check the existing transaction before sending again.</p>
              <Button type="submit" size="sm" className="self-start" disabled={busy !== null} aria-busy={busy === 'record' || undefined}>{busy === 'record' ? 'Verifying…' : 'Verify and record refund'}</Button>
            </form>
          </div>
        )}
        {problem && <p id={`${id}-error`} ref={errorRef} tabIndex={-1} role="alert" className="mt-2 text-sm font-medium text-red-700 [overflow-wrap:anywhere]">{problem.message}</p>}
        {problem?.verify && onVerifyWallet && <Button type="button" size="sm" className="mt-2" disabled={busy !== null} aria-busy={busy === 'verify' || undefined} onClick={() => { void verifyWallet(); }}>{busy === 'verify' ? 'Waiting for your wallet…' : 'Verify wallet'}</Button>}
      </div>
    </section>
  );
}
