'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InvoiceSummary } from '@/components/billing/InvoiceSummary';
import { CommissionEntries } from '@/components/billing/CommissionEntries';
import { PlanPanel } from '@/components/builder/PlanPanel';
import { CommissionStatements } from '@/components/billing/CommissionStatements';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';
import { cadences, formatDate, formatMoney, subscriptionStatuses, type MerchantBillingView } from '@/lib/platformAdmin/view';

const endpoint = '/api/store/billing';

// accountId: the account whose stores the page shows. storeId: the store whose billing this is (null: the owner's first store). The page remounts this (key)
// when the store changes.
export function MerchantBilling({ accountId, ownerWallet, storeId = null }: { accountId: string; ownerWallet: string; storeId?: string | null }) {
  const [view, setView] = useState<MerchantBillingView | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const url = storeId ? `${endpoint}?storeId=${encodeURIComponent(storeId)}` : endpoint;
        const response = await ownerFetch(accountId, url, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) {
          const refused = isAccountChanged(await response.json().catch(() => null));
          throw new Error(refused ? ACCOUNT_CHANGED_MESSAGE : 'Could not load billing. Please try again.');
        }
        const data: MerchantBillingView = await response.json();
        if (!controller.signal.aborted) setView(data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load billing.');
      }
    }
    void load();
    return () => controller.abort();
  }, [accountId, revision, storeId]);

  function refresh() {
    setView(null);
    setSelected('');
    setError('');
    setRevision((value) => value + 1);
  }

  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const plan = view?.plans.find((candidate) => candidate.id === selected);
    if (!plan || pending) return;
    setPending(true);
    setError('');
    try {
      const response = await ownerFetch(accountId, endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...plan, ownerWallet, ...(storeId ? { storeId } : {}) }),
      });
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || 'Could not enroll in this plan.');
      }
      setNotice('Your subscription is recorded.');
      refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not enroll in this plan.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="merchant-billing-heading" className="mt-4 space-y-3 rounded-lg border bg-card p-4 text-card-foreground">
      <h3 id="merchant-billing-heading" className="font-semibold">Merchant billing</h3>
      <PlanPanel accountId={accountId} />
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && (
        <>
          <Alert variant="destructive">{error}</Alert>
          <Button type="button" variant="outline" disabled={pending} onClick={refresh}>Refresh billing</Button>
        </>
      )}
      {!view && !error && <p role="status" className="text-sm text-muted-foreground">Loading billing…</p>}
      {view?.subscription && (
        <div className="space-y-1 text-sm">
          <p className="break-words font-medium">{view.subscription.planName}</p>
          <p>{formatMoney(view.subscription.priceCents)} · {cadences[view.subscription.cadence]} · {subscriptionStatuses[view.subscription.status]}</p>
          <p>Recorded renewal date {formatDate(view.subscription.renewsAt)} UTC</p>
        </div>
      )}
      {view?.mode === 'OFF' && <p className="text-sm text-muted-foreground">Platform billing is off.</p>}
      {view?.mode === 'COMMISSION' && view.commissionBps !== null && (
        <p className="text-sm text-muted-foreground">Configured commission rate {view.commissionBps / 100}%.</p>
      )}
      {view?.mode === 'SUBSCRIPTIONS' && !view.enrollmentOpen && (
        <p className="text-sm text-muted-foreground">Subscription enrollment is closed because a switch to commissions is scheduled.</p>
      )}
      {view?.enrollmentOpen && !view.hasStore && <p className="text-sm text-muted-foreground">Save your store before choosing a plan.</p>}
      {view?.enrollmentOpen && view.hasStore && !view.subscription && (
        view.plans.length ? (
          <form onSubmit={enroll} className="space-y-3">
            <fieldset disabled={pending} className="space-y-2">
              <legend className="mb-2 text-sm font-medium">Choose an optional subscription plan</legend>
              {view.plans.map((plan) => (
                <label key={plan.id} className="flex min-h-11 items-center gap-3 rounded-md border p-3 text-sm">
                  <input type="radio" name="merchant-plan" checked={selected === plan.id} onChange={() => setSelected(plan.id)} />
                  <span className="min-w-0 break-words">{plan.name} · {formatMoney(plan.priceCents)} · {cadences[plan.cadence]}</span>
                </label>
              ))}
            </fieldset>
            <p className="text-sm text-muted-foreground">Enrolling records your subscription. Automatic charges are currently unavailable.</p>
            <Button type="submit" disabled={!selected || pending || Boolean(error)}>{pending ? 'Enrolling…' : 'Enroll in plan'}</Button>
          </form>
        ) : <p className="text-sm text-muted-foreground">No subscription plans are available yet.</p>
      )}
      {view && view.invoices.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="text-sm font-semibold">Recent invoices</h4>
          <ul className="divide-y">
            {view.invoices.map((invoice) => (
              <li key={invoice.id} className="py-3"><InvoiceSummary invoice={invoice} /></li>
            ))}
          </ul>
        </div>
      )}
      {view && view.commissions.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="text-sm font-semibold">Recent commissions</h4>
          <CommissionEntries entries={view.commissions} totals={view.commissionTotals} />
        </div>
      )}
      {view?.hasStore && <CommissionStatements accountId={accountId} storeId={storeId} />}
    </section>
  );
}
