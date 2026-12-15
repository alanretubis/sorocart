'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAvailableWallets } from '@/hooks/useAvailableWallets';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';
import { planRank, type Plan } from '@/lib/plans/catalog';
import type { AccountStatus } from '@/lib/plans/status';
import type { PlanPayment, PlanView } from '@/lib/plans/view';
import { formatDate, formatMoney } from '@/lib/platformAdmin/view';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { payWithWallet } from '@/lib/stellar/freighterPay';
import type { StellarWallet } from '@/lib/stellar/wallets';

const endpoint = '/api/account/plan';
const STATUS: Record<AccountStatus, string> = {
  NOT_REQUIRED: '', FREE: 'Active', TRIAL: 'Free trial', ACTIVE: 'Paid', GRACE: 'Payment due', UNAVAILABLE: 'Stores closed', SUSPENDED: 'Suspended',
};
const CONFIRM_TRIES = 5;
const CONFIRM_WAIT_MS = 2000;

const storage = (mb: number) => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`);
const count = (value: number) => value.toLocaleString('en-US');
const LIMITS = [
  { key: 'stores', label: 'Stores', format: count },
  { key: 'products', label: 'Products', format: count },
  { key: 'ordersPerMonth', label: 'Orders this month', format: count },
  { key: 'storageMb', label: 'File storage', format: storage },
] as const;

function Usage({ view, plan }: { view: PlanView; plan: Plan }) {
  return (
    <ul className="grid gap-3">
      {LIMITS.map(({ key, label, format }) => {
        const used = view.usage[key];
        const limit = plan.limits[key];
        const full = used >= limit;
        return (
          <li key={key} className="text-sm">
            <div className="mb-1 flex justify-between gap-3">
              <span>{label}</span>
              <span className={full ? 'font-semibold text-red-700 dark:text-red-400' : 'text-muted-foreground'}>{format(used)} of {format(limit)}</span>
            </div>
            <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}
              aria-valuetext={`${format(used)} of ${format(limit)}`} className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div className={`h-full ${full ? 'bg-red-600' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
            </div>
            {full && <p className="mt-1 text-xs text-red-700 dark:text-red-400">Limit reached.{plan.key === 'PREMIUM' ? '' : ' Upgrade to add more.'}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function statusLine(view: PlanView): string {
  const until = view.until ? formatDate(view.until) : '';
  switch (view.status) {
    case 'TRIAL': return `Your trial ends on ${until} UTC. Your account then moves to Free.`;
    case 'ACTIVE': return `Paid until ${until} UTC.`;
    case 'GRACE': return `Your plan has ended. Pay by ${until} UTC to keep your stores open.`;
    case 'UNAVAILABLE': return 'Your stores are closed to shoppers. Pay for your plan to reopen them, or move to Free.';
    case 'SUSPENDED': return 'Your account is suspended and your stores are closed to shoppers.';
    default: return 'You are on the Free plan.';
  }
}

// The account's plan: its status, usage against its limits, and the ways to change or pay for it. One plan covers every
// store of the account, so this does not depend on the store shown.
export function PlanPanel({ accountId }: { accountId: string }) {
  const [view, setView] = useState<PlanView | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<Plan | null>(null);
  const [leaving, setLeaving] = useState<Plan | null>(null);
  // A payment that was sent but not confirmed yet: only its confirmation is tried again, never the payment.
  const [sent, setSent] = useState<{ invoiceId: string; txHash: string } | null>(null);
  const wallets = useAvailableWallets();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const call = useCallback(async <T,>(path: string, body?: unknown): Promise<T> => {
    const response = await ownerFetch(accountId, `${endpoint}${path}`, body === undefined ? { cache: 'no-store' } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (response.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
    const data = await response.json().catch(() => null);
    if (isAccountChanged(data)) throw new Error(ACCOUNT_CHANGED_MESSAGE);
    if (!response.ok) throw new Error(typeof data?.error === 'string' && response.status < 500 ? data.error : 'That didn’t work. Please try again.');
    return data as T;
  }, [accountId]);

  const load = useCallback(async () => {
    const next = await call<PlanView>('');
    if (mounted.current) setView(next);
  }, [call]);

  useEffect(() => { load().catch(() => { if (mounted.current) setError('Could not load your plan. Please try again.'); }); }, [load]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try { await work(); } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'That didn’t work. Please try again.');
    } finally { if (mounted.current) setBusy(false); }
  }

  const change = (body: Record<string, string>, done: string) => run(async () => {
    setView(await call<PlanView>('', body));
    setLeaving(null);
    setNotice(done);
  });

  async function confirm(payment: { invoiceId: string; txHash: string }) {
    for (let attempt = 1; ; attempt++) {
      const { result } = await call<{ result: 'paid' | 'pending' }>('/pay/confirm', payment);
      if (result === 'paid') break;
      if (attempt >= CONFIRM_TRIES) throw new Error("Your payment was sent, but the network hasn't confirmed it yet. Check again in a moment. Don't pay again.");
      await new Promise((resolve) => { setTimeout(resolve, CONFIRM_WAIT_MS); });
    }
    await finish();
  }

  async function finish() {
    setSent(null);
    setChoice(null);
    await load();
    setNotice('Payment received. Your plan is up to date.');
  }

  const pay = (plan: Plan, wallet: StellarWallet) => run(async () => {
    const prepared = await call<{ paid: true } | { paid: false; payment: PlanPayment }>('/pay', { plan: plan.key });
    if (prepared.paid) { await finish(); return; }
    const { invoiceId, amount, memo, destination, usdcIssuer, networkPassphrase, horizonUrl } = prepared.payment;
    const { txHash } = await payWithWallet({
      payable: true, paymentStatus: 'UNPAID', assetCode: 'USDC', amount, destination, memo, network: 'testnet', networkPassphrase,
      usdcIssuer, horizonUrl, paidAt: null, txHash: null, extraTxHashes: [], uri: null,
    }, wallet);
    const payment = { invoiceId, txHash };
    setSent(payment);
    await confirm(payment);
  });

  if (!view) {
    return error
      ? <><Alert variant="destructive">{error}</Alert><Button type="button" variant="outline" disabled={busy} onClick={() => { void run(load); }}>Try again</Button></>
      : <p role="status" className="text-sm text-muted-foreground">Loading your plan…</p>;
  }
  if (!view.required && view.status !== 'SUSPENDED') return null;

  const current = view.plans.find((plan) => plan.key === view.plan);
  const suspended = view.status === 'SUSPENDED';
  const next = view.plans.find((plan) => plan.key === view.nextPlan);
  const canRenew = view.status !== 'ACTIVE' || (view.renewFrom !== null && new Date(view.renewFrom) <= new Date());
  const alert = error && <Alert variant="destructive">{error}</Alert>;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h4 className="text-base font-semibold">{current ? `${current.name} plan` : 'Your plan'} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-100">{STATUS[view.status]}</span></h4>
        <p className="text-sm">{statusLine(view)}</p>
        {view.suspendedReason && <p className="text-sm">Reason: {view.suspendedReason}</p>}
        {next && <p className="text-sm">Your account moves to {next.name} when the paid period ends.</p>}
      </div>
      {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
      {!choice && !leaving && alert}
      {current && <Usage view={view} plan={current} />}
      {sent && <Button type="button" disabled={busy} onClick={() => { void run(() => confirm(sent)); }}>{busy ? 'Checking…' : 'Check my payment'}</Button>}
      {!suspended && (
        <ul className="grid gap-3" aria-label="Plans">
          {view.plans.map((plan) => {
            const isCurrent = plan.key === view.plan;
            const lower = view.paidPlan !== null && planRank(plan.key) < planRank(view.paidPlan) && ['ACTIVE', 'GRACE', 'UNAVAILABLE'].includes(view.status);
            const payable = plan.key !== 'FREE' && !lower && (!isCurrent || view.status === 'TRIAL' || canRenew);
            return (
              <li key={plan.key} className="rounded-md border p-3 text-sm">
                <p className="font-semibold">{plan.name} · {formatMoney(plan.priceCents)} a month{isCurrent ? ' · Current plan' : ''}</p>
                <p className="mt-1 text-muted-foreground">
                  {count(plan.limits.stores)} {plan.limits.stores === 1 ? 'store' : 'stores'}, {count(plan.limits.products)} products, {count(plan.limits.ordersPerMonth)} orders a month, {storage(plan.limits.storageMb)} of files
                </p>
                <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
                  {payable && view.canPay && !sent && (
                    <Button type="button" size="sm" disabled={busy} onClick={() => { setError(''); setChoice(plan); }}>
                      {plan.key === view.paidPlan ? `Renew ${plan.name}` : `Choose ${plan.name}`}
                    </Button>
                  )}
                  {plan.key === 'STANDARD' && view.canTrial && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void change({ action: 'trial' }, 'Your free trial has started.'); }}>
                      Try free for {view.trialDays} days
                    </Button>
                  )}
                  {lower && plan.key !== view.nextPlan && !isCurrent && (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setError(''); setLeaving(plan); }}>
                      {plan.key === 'FREE' ? 'Cancel plan' : `Move to ${plan.name}`}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!suspended && !view.canPay && <p className="text-sm text-muted-foreground">Plan payments open soon.</p>}
      {next && <Button type="button" variant="outline" disabled={busy} onClick={() => { void change({ action: 'keep' }, 'You are keeping your plan.'); }}>Keep my current plan</Button>}
      {view.invoices.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="text-sm font-semibold">Plan payments</h4>
          <ul className="divide-y text-sm">
            {view.invoices.map((invoice) => (
              <li key={invoice.id} className="py-2">
                <p>{invoice.planName} · {formatMoney(invoice.priceCents)} · paid {formatDate(invoice.paidAt)}</p>
                <p className="text-muted-foreground">{formatDate(invoice.periodStart)} to {formatDate(invoice.periodEnd)} UTC</p>
                <a href={explorerTxUrl('testnet', invoice.txHash)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">View transaction<span className="sr-only"> (opens in a new tab)</span></a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={choice !== null} onOpenChange={(open) => { if (!open && !busy) { setChoice(null); setError(''); } }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Pay for {choice?.name}</DialogTitle>
            <DialogDescription>
              {choice && `${choice.priceCents / 100} USDC on Stellar Testnet for one month.`}
              {view.status === 'ACTIVE' && choice?.key !== view.paidPlan ? ' The month starts today. Unused days of your current plan are not credited.' : ''}
            </DialogDescription>
          </DialogHeader>
          {alert}
          {sent
            ? <Button type="button" disabled={busy} onClick={() => { void run(() => confirm(sent)); }}>{busy ? 'Checking…' : 'Check my payment'}</Button>
            : wallets.map((wallet) => (
              <Button key={wallet} type="button" disabled={busy} aria-busy={busy} onClick={() => { if (choice) void pay(choice, wallet); }}>
                {busy ? 'Paying…' : `Pay with ${wallet}`}
              </Button>
            ))}
        </DialogContent>
      </Dialog>

      <Dialog open={leaving !== null} onOpenChange={(open) => { if (!open && !busy) { setLeaving(null); setError(''); } }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{leaving?.key === 'FREE' ? 'Cancel your plan?' : `Move to ${leaving?.name}?`}</DialogTitle>
            <DialogDescription>
              {view.status === 'ACTIVE' ? `You keep your current plan until ${view.until ? formatDate(view.until) : 'it ends'} UTC. ` : 'This takes effect now. '}
              Your account then has the {leaving?.name} plan&apos;s limits.
            </DialogDescription>
          </DialogHeader>
          {alert}
          <Button type="button" disabled={busy} onClick={() => { if (leaving) void change({ action: 'move-down', plan: leaving.key }, `Your account ${view.status === 'ACTIVE' ? 'will move' : 'has moved'} to ${leaving.name}.`); }}>
            {leaving?.key === 'FREE' ? 'Cancel plan' : `Move to ${leaving?.name}`}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setLeaving(null)}>Keep my plan</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
