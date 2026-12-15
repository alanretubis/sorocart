'use client';

import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  billingModes, cadences, formatDate, formatMoney, subscriptionStatuses,
  type AdminDashboardView, type BillingMode, type BillingStore, type MerchantPlan, type SubscriptionRecord, type SubscriptionStatus,
} from '@/lib/platformAdmin/view';

export const panelClass = 'min-w-0 rounded-xl border bg-card p-4 text-card-foreground sm:p-6';
const selectClass = 'h-12 w-full rounded-md border border-input bg-background px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:text-sm';
export type SaveBilling = (data: Record<string, string>) => Promise<void>;

// `storeId` is the store a store-scoped action is for; the server refuses those actions without it.
export function AdminForm({ title, action, recordId, storeId, submit, save, children }: {
  title: string;
  action: string;
  recordId?: string;
  storeId?: string;
  submit: string;
  save: SaveBilling;
  children?: ReactNode;
}) {
  const reason = useId();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value)]));
    setPending(true);
    setMessage('');
    setFailed(false);
    try {
      await save({ ...data, action, ...(recordId && { id: recordId }), ...(storeId && { storeId }) });
      form.reset();
      setMessage('Saved.');
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Could not save changes.');
    } finally { setPending(false); }
  }

  return (
    <form onSubmit={(event) => { void submitForm(event); }}>
      <fieldset disabled={pending} className="grid min-w-0 gap-3">
        <legend className="mb-3 font-semibold">{title}</legend>
        {children}
        <div className="grid gap-1.5">
          <Label htmlFor={reason}>Reason for change</Label>
          <Input id={reason} name="reason" required maxLength={300} />
        </div>
        {message && (failed ? <Alert variant="destructive">{message}</Alert> : <p role="status" className="text-sm">{message}</p>)}
        <Button type="submit" aria-busy={pending} className="min-h-11 justify-self-start">{pending ? 'Saving…' : submit}</Button>
      </fieldset>
    </form>
  );
}

export function IssueInvoiceForm({ record, save }: { record: SubscriptionRecord; save: SaveBilling }) {
  const start = useId();
  return (
    <section className={panelClass}>
      <AdminForm title="Record a subscription invoice" action="issueInvoice" recordId={record.id} storeId={record.store.id} submit="Issue invoice" save={save}>
        <p className="text-sm">{formatMoney(record.priceCents)} · {cadences[record.cadence]}</p>
        <p className="text-sm text-muted-foreground">The invoice covers one billing interval. No automatic payment is collected.</p>
        <div className="grid gap-1.5">
          <Label htmlFor={start}>Period start (UTC)</Label>
          <Input id={start} name="periodStart" type="date" required min={record.startsAt.slice(0, 10)} max={record.renewsAt.slice(0, 10)} defaultValue={record.startsAt.slice(0, 10)} />
        </div>
      </AdminForm>
    </section>
  );
}

export function VoidInvoiceForm({ id, storeId, save }: { id: string; storeId: string; save: SaveBilling }) {
  return (
    <details className="mt-3 rounded-md border p-2">
      <summary className="cursor-pointer text-sm font-medium">Void this invoice</summary>
      <div className="mt-3">
        <AdminForm title="Void invoice" action="voidInvoice" recordId={id} storeId={storeId} submit="Void invoice" save={save} />
      </div>
    </details>
  );
}

export function RecordInvoicePaymentForm({ id, storeId, balance, save }: { id: string; storeId: string; balance: number; save: SaveBilling }) {
  const field = useId();
  return (
    <details className="mt-3 rounded-md border p-2">
      <summary className="cursor-pointer text-sm font-medium">Record a received payment</summary>
      <div className="mt-3">
        <AdminForm title="Record invoice payment" action="recordInvoicePayment" recordId={id} storeId={storeId} submit="Record payment" save={save}>
          <p className="text-sm text-muted-foreground">Record an amount already received outside SoroCart.</p>
          <Label htmlFor={`${field}-amount`}>Amount received in USD</Label>
          <Input id={`${field}-amount`} name="amount" type="number" step="0.01" min="0.01" max={balance / 100} required />
          <Label htmlFor={`${field}-reference`}>Payment reference</Label>
          <Input id={`${field}-reference`} name="reference" required maxLength={120} />
          <Label htmlFor={`${field}-date`}>Received date (UTC)</Label>
          <Input id={`${field}-date`} name="receivedOn" type="date" required max={new Date().toISOString().slice(0, 10)} />
        </AdminForm>
      </div>
    </details>
  );
}

export function ReverseInvoicePaymentForm({ id, storeId, save }: { id: string; storeId: string; save: SaveBilling }) {
  return (
    <details className="mt-2 rounded-md border p-2">
      <summary className="cursor-pointer text-sm font-medium">Reverse this payment record</summary>
      <div className="mt-3">
        <AdminForm title="Reverse invoice payment" action="reverseInvoicePayment" recordId={id} storeId={storeId} submit="Reverse payment" save={save} />
      </div>
    </details>
  );
}

export function BillingPolicyForm({ current, scheduled, save }: {
  current: AdminDashboardView['policy'];
  scheduled: AdminDashboardView['scheduledPolicy'];
  save: SaveBilling;
}) {
  const [mode, setMode] = useState<BillingMode>(current?.mode ?? 'OFF');
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={panelClass}>
        <h2 className="mb-2 text-lg font-semibold">Current billing mode</h2>
        <p>{billingModes[current?.mode ?? 'OFF']}{current?.commissionBps ? ` (${current.commissionBps / 100}%)` : ''}</p>
        {current && <p className="mt-1 text-sm text-muted-foreground">Effective {formatDate(current.effectiveAt)} UTC</p>}
        {scheduled && (
          <div className="mt-4 grid gap-3 border-t pt-4">
            <p className="text-sm">Scheduled for {formatDate(scheduled.effectiveAt)} UTC · {billingModes[scheduled.mode]}{scheduled.commissionBps ? ` (${scheduled.commissionBps / 100}%)` : ''}</p>
            <AdminForm title="Cancel scheduled change" action="cancelPolicy" recordId={scheduled.id} submit="Cancel schedule" save={save} />
          </div>
        )}
      </section>
      {!scheduled && (
        <section className={panelClass}>
          <AdminForm title="Change billing mode" action="savePolicy" submit="Save billing mode" save={save}>
            <div className="grid gap-1.5">
              <Label htmlFor="billing-mode">Billing mode</Label>
              <select id="billing-mode" name="mode" className={selectClass} value={mode} onChange={(event) => setMode(event.target.value as BillingMode)}>
                {Object.entries(billingModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            {mode === 'COMMISSION' && (
              <div className="grid gap-1.5">
                <Label htmlFor="commission-percent">Commission percent</Label>
                <Input id="commission-percent" name="commission" type="number" min="0.01" max="100" step="0.01"
                  defaultValue={current?.commissionBps ? current.commissionBps / 100 : undefined} required />
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="billing-effective">Effective date (UTC)</Label>
              <Input id="billing-effective" name="effectiveDate" type="date" />
              <p className="text-sm text-muted-foreground">Leave blank to apply immediately.</p>
            </div>
          </AdminForm>
        </section>
      )}
    </div>
  );
}

// The settings of the 'Plans with limits' mode.
export function BillingSettingsForm({ settings, save }: { settings: AdminDashboardView['settings']; save: SaveBilling }) {
  return (
    <section className={panelClass}>
      <AdminForm title="Plan settings" action="saveBillingSettings" submit="Save plan settings" save={save}>
        <div className="grid gap-1.5">
          <Label htmlFor="billing-address">Stellar address that receives plan payments</Label>
          <Input id="billing-address" name="billingAddress" maxLength={56} autoComplete="off" spellCheck={false} defaultValue={settings.billingAddress ?? ''} />
          <p className="text-sm text-muted-foreground">{settings.billingAddress ? 'It needs a USDC trustline.' : 'Owners cannot pay for a plan until this is set. It needs a USDC trustline.'}</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="trial-days">Free trial length in days</Label>
          <Input id="trial-days" name="trialDays" type="number" min="1" max="90" required defaultValue={settings.trialDays} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="grace-days">Days to pay after a plan ends</Label>
          <Input id="grace-days" name="graceDays" type="number" min="0" max="60" required defaultValue={settings.graceDays} />
        </div>
      </AdminForm>
    </section>
  );
}

// Suspends or restores the account that owns a store. All of the account's stores follow.
export function SuspensionForm({ storeId, suspended, save }: { storeId: string; suspended: boolean; save: SaveBilling }) {
  return (
    <details className="w-full rounded-md border p-2">
      <summary className="cursor-pointer text-sm font-medium">{suspended ? 'Restore this account' : 'Suspend this account'}</summary>
      <div className="mt-3">
        <AdminForm title={suspended ? 'Restore account' : 'Suspend account'} action="setSuspension" storeId={storeId} submit={suspended ? 'Restore account' : 'Suspend account'} save={save}>
          <input type="hidden" name="suspended" value={suspended ? 'false' : 'true'} />
          <p className="text-sm text-muted-foreground">{suspended ? 'Reopens every store this account owns.' : 'Closes every store this account owns to shoppers. The owner sees the reason you enter.'}</p>
        </AdminForm>
      </div>
    </details>
  );
}

export function PlanForm({ plan, save }: { plan: MerchantPlan | null; save: SaveBilling }) {
  return (
    <section className={panelClass}>
      <AdminForm title={plan ? `Edit ${plan.name}` : 'Create a plan'} action="savePlan" recordId={plan?.id}
        submit={plan ? 'Save plan' : 'Create plan'} save={save}>
        <div className="grid gap-1.5">
          <Label htmlFor="plan-name">Plan name</Label>
          <Input id="plan-name" name="name" required maxLength={80} defaultValue={plan?.name} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="plan-price">Price in USD</Label>
          <Input id="plan-price" name="price" type="number" inputMode="decimal" min="0.01" max="100000" step="0.01" required
            defaultValue={plan ? (plan.priceCents / 100).toFixed(2) : undefined} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="plan-cadence">Renewal interval</Label>
          <select id="plan-cadence" name="cadence" defaultValue={plan?.cadence ?? 'MONTHLY'} className={selectClass}>
            {Object.entries(cadences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </AdminForm>
      {plan && (
        <div className="mt-5 border-t pt-4">
          <AdminForm title="Archive plan" action="archivePlan" recordId={plan.id} submit="Archive plan" save={save} />
        </div>
      )}
    </section>
  );
}

export function SubscriptionForm({ store, plans, save }: {
  store: BillingStore;
  plans: MerchantPlan[];
  save: SaveBilling;
}) {
  return (
    <section className={panelClass}>
      <AdminForm title={`Add subscription for ${store.name || store.handle || 'store'}`} action="saveSubscription" storeId={store.id}
        submit="Add subscription" save={save}>
        <p className="text-sm text-muted-foreground">Use this form after the merchant opts into a plan.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="subscription-plan">Plan</Label>
          <select id="subscription-plan" name="planId" required className={selectClass} defaultValue="">
            <option value="" disabled>Choose a plan</option>
            {plans.filter((plan) => !plan.archivedAt).map((plan) =>
              <option key={plan.id} value={plan.id}>{plan.name} · {formatMoney(plan.priceCents)} · {cadences[plan.cadence]}</option>)}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="subscription-renew">Next renewal date (UTC)</Label>
          <Input id="subscription-renew" name="renewalDate" type="date" required />
        </div>
      </AdminForm>
    </section>
  );
}

export function UpdateSubscriptionForm({ record, save }: { record: SubscriptionRecord; save: SaveBilling }) {
  return (
    <section className={panelClass}>
      <AdminForm title={`Manage ${record.planName} subscription`} action="updateSubscription" recordId={record.id} storeId={record.store.id}
        submit="Save subscription record" save={save}>
        <div className="grid gap-1.5">
          <Label htmlFor="subscription-status">Subscription status</Label>
          <select id="subscription-status" name="status" defaultValue={record.status} className={selectClass}>
            {(Object.keys(subscriptionStatuses) as SubscriptionStatus[]).map((value) =>
              <option key={value} value={value}>{subscriptionStatuses[value]}</option>)}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="updated-renewal">New renewal date (UTC)</Label>
          <Input id="updated-renewal" name="renewalDate" type="date" />
          <p className="text-sm text-muted-foreground">Current date is {formatDate(record.renewsAt)}.</p>
        </div>
      </AdminForm>
    </section>
  );
}
