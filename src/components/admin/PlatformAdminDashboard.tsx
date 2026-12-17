'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { InvoiceSummary } from '@/components/billing/InvoiceSummary';
import { CommissionEntries } from '@/components/billing/CommissionEntries';
import { CommissionStatements } from '@/components/billing/CommissionStatements';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SkipLink } from '@/components/ui/skip-link';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ADMIN_CODE_REQUIRED, ADMIN_PAGE_SIZE, billingModes, cadences, formatDate, formatMoney, paidInvoiceCents, subscriptionStatuses,
  type AdminDashboardView, type BillingStore, type MerchantPlan, type SubscriptionRecord,
} from '@/lib/platformAdmin/view';
import {
  BillingPolicyForm, BillingSettingsForm, IssueInvoiceForm, panelClass, PlanForm, RecordInvoicePaymentForm,
  ReverseInvoicePaymentForm, SubscriptionForm, SuspensionForm, UpdateSubscriptionForm, VoidInvoiceForm, type SaveBilling,
} from './BillingForms';
import { PLAN_SEED } from '@/lib/plans/catalog';
import { HeldProblems } from './HeldProblems';
import { AccountPlans } from './AccountPlans';
import { StoreIdentity } from './StoreIdentity';
import { AdminCodeForm, AdminSignIn } from './AdminSignIn';

type List = 'stores' | 'plans' | 'subscriptions' | 'invoices' | 'commissions' | 'audit';
type CommissionFilters = 'commissionStore' | 'commissionAsset' | 'commissionFrom' | 'commissionTo';
type Query = Partial<Record<List | 'q' | 'plan' | CommissionFilters, string>>;
type Account = { id: string; email: string | null; method: string };
const auditTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

function Pages({ label, page, total, onPage }: { label: string; page: number; total: number; onPage: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  if (last === 1) return null;
  return (
    <nav aria-label={`${label} pages`} className="mt-4 flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="text-sm">Page {page} of {last}</span>
      <Button type="button" variant="outline" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  );
}

function Search({ id, label, value, onSearch }: { id: string; label: string; value?: string; onSearch: (search: string) => void }) {
  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim());
  }

  return (
    <form onSubmit={find} className="my-3 grid max-w-xl gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap gap-2">
        <Input id={id} name="search" type="search" defaultValue={value} maxLength={100} className="min-w-36 flex-1" />
        <Button variant="outline" type="submit">Search</Button>
      </div>
    </form>
  );
}

const accountStatuses = { FREE: '', NOT_REQUIRED: '', TRIAL: 'trial', ACTIVE: 'paid', GRACE: 'payment due', UNAVAILABLE: 'unpaid, stores closed', SUSPENDED: 'suspended' } as const;

// " · Premium, paid until Jan 3, 2027"; empty when no plan applies.
function accountLabel({ plan, status, until }: AdminDashboardView['stores']['items'][number]['account']): string {
  const name = PLAN_SEED.find((seed) => seed.key === plan)?.name;
  const parts = [name && `${name} plan`, accountStatuses[status] && `${accountStatuses[status]}${until ? ` until ${formatDate(until)}` : ''}`].filter(Boolean);
  return parts.length ? ` · ${parts.join(', ')}` : '';
}

function StoreList({ stores, select, prepareStatement, paginate, search, filter, enrolledMode, save }: {
  stores: AdminDashboardView['stores'];
  select: (store: BillingStore) => void;
  prepareStatement: (store: BillingStore) => void;
  paginate: (page: number) => void;
  search: (query: string) => void;
  filter?: string;
  enrolledMode: boolean;
  save: SaveBilling;
}) {
  return (
    <section className={panelClass}>
      <h2 className="text-lg font-semibold">Merchant stores</h2>
      <Search id="merchant-search" label="Search by store name, handle, wallet address or email" value={filter} onSearch={search} />
      {stores.items.length ? (
        <ul className="divide-y">
          {stores.items.map((store) => (
            <li key={store.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <StoreIdentity store={store} link={Boolean(store.publishedAt)} />
                <p className="mt-1 text-sm text-muted-foreground">{store.publishedAt ? 'Published' : 'Draft'}{accountLabel(store.account)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => prepareStatement(store)}>Prepare statement</Button>
                {enrolledMode && <Button type="button" variant="outline" onClick={() => select(store)}>Add subscription</Button>}
              </div>
              <SuspensionForm key={store.account.status} storeId={store.id} suspended={store.account.status === 'SUSPENDED'} save={save} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No matching stores.</p>}
      <Pages label="Store" {...stores} onPage={paginate} />
    </section>
  );
}

export function PlatformAdminDashboard() {
  // undefined while the session is being read; null when signed out.
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [query, setQuery] = useState<Query>({});
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState<{ owner: string; view: AdminDashboardView } | null>(null);
  const [problem, setProblem] = useState<{ owner: string; message: string; status: number; code?: string } | null>(null);
  const [tab, setTab] = useState('overview');
  const [store, setStore] = useState<BillingStore | null>(null);
  const [statementStore, setStatementStore] = useState<BillingStore | null>(null);
  const [plan, setPlan] = useState<MerchantPlan | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null);
  // A change waiting for an emailed code: called with whether the code was accepted.
  const waitingForCode = useRef<((confirmed: boolean) => void) | null>(null);
  const [askingForCode, setAskingForCode] = useState(false);
  const accountId = account?.id ?? null;
  const data = loaded && loaded.owner === accountId ? loaded.view : null;
  const failure = problem && problem.owner === accountId ? problem : null;
  // An admin account in a browser not confirmed by an emailed code in the last 30 days.
  const confirmBrowser = failure?.code === ADMIN_CODE_REQUIRED;
  // A signed-in account without admin access (another account, or a wallet sign-in) can sign in again.
  const showSignIn = account === null || failure?.status === 401 || failure?.status === 403;

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/auth/session', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.json() as Promise<{ account?: Account | null }>)
      .then((payload) => { if (!controller.signal.aborted) setAccount(payload.account ?? null); })
      .catch(() => { if (!controller.signal.aborted) setAccount(null); });
    return () => controller.abort();
  }, [sessionVersion]);

  useEffect(() => {
    if (!accountId) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) if (value) params.set(name, value);
    void fetch(`/api/admin?${params}`, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      const payload = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw Object.assign(new Error(payload.error || 'Could not load the platform dashboard.'), { status: response.status, code: payload.code });
      setProblem(null);
      setLoaded({ owner: accountId, view: payload });
    }).catch((reason: Error & { status?: number; code?: string }) => {
      if (controller.signal.aborted) return;
      setLoaded(null);
      setProblem({ owner: accountId, message: reason.message, status: reason.status ?? 0, code: reason.code });
    });
    return () => controller.abort();
  }, [accountId, query, version]);

  const clearSelections = () => {
    setLoaded(null);
    setStore(null);
    setStatementStore(null);
    setPlan(null);
    setSubscription(null);
  };
  // After a sign-in or sign-out. The account id can stay the same (a wallet or Google session on an admin
  // account, then an email sign-in to it), so the dashboard is reloaded through `version` as well.
  const refreshSession = () => {
    clearSelections();
    setProblem(null);
    setSessionVersion((value) => value + 1);
    setVersion((value) => value + 1);
  };
  async function signOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('logout failed');
      refreshSession();
    } catch {
      setSignOutError('Could not sign out. Check your connection and try again.');
    } finally {
      setSigningOut(false);
    }
  }

  const goToPage = (name: List, value: number) => setQuery((previous) => ({ ...previous, [name]: String(value) }));
  const searchStores = (q: string) => setQuery((previous) => ({ ...previous, q, stores: '1' }));
  const searchPlans = (planName: string) => setQuery((previous) => ({ ...previous, plan: planName, plans: '1' }));
  function filterCommissions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setQuery((previous) => ({
      ...previous, commissions: '1',
      commissionStore: String(fields.get('commissionStore') ?? '').trim(),
      commissionAsset: String(fields.get('commissionAsset') ?? ''),
      commissionFrom: String(fields.get('commissionFrom') ?? ''),
      commissionTo: String(fields.get('commissionTo') ?? ''),
    }));
  }
  const pickStore = (next: BillingStore) => { setStore(next); setTab('subscriptions'); };
  const pickStatementStore = (next: BillingStore) => { setStatementStore(next); setTab('statements'); };

  const answerCode = (confirmed: boolean) => {
    waitingForCode.current?.(confirmed);
    waitingForCode.current = null;
    setAskingForCode(false);
  };
  const send = async (values: Record<string, string>) => {
    const response = await fetch('/api/admin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    });
    return { response, payload: await response.json() };
  };
  const save = async (values: Record<string, string>) => {
    let { response, payload } = await send(values);
    if (payload.code === ADMIN_CODE_REQUIRED) {
      // Nothing was changed: ask for a code, then send the same change again.
      const confirmed = await new Promise<boolean>((resolve) => { waitingForCode.current = resolve; setAskingForCode(true); });
      if (!confirmed) throw new Error('Not saved. This change needs an emailed code.');
      ({ response, payload } = await send(values));
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) setVersion((value) => value + 1);
      throw new Error(payload.error || 'Could not save billing changes.');
    }
    if (values.action === 'saveSubscription') setStore(null);
    setVersion((value) => value + 1);
  };
  const currentPlan = data?.plans.items.find((item) => plan?.id === item.id && !item.archivedAt);
  const currentSubscription = data?.subscriptions.items.find((item) => subscription?.id === item.id && item.status !== 'CANCELED');

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SkipLink target="admin-main" />
      <header className="border-b">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link href="/" className="rounded-sm text-lg font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">SoroCart</Link>
          {account && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              {account.email && <span className="min-w-0 break-all">{`Signed in as ${account.email}`}</span>}
              <Button type="button" variant="outline" disabled={signingOut} aria-busy={signingOut || undefined} onClick={() => { void signOut(); }}>
                {signingOut ? 'Signing out…' : 'Sign out'}
              </Button>
              {signOutError && <p role="alert" className="w-full text-sm text-red-700">{signOutError}</p>}
            </div>
          )}
        </div>
      </header>
      <main id="admin-main" tabIndex={-1} className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Platform admin</h1>
        {confirmBrowser && account?.email ? (
          <section aria-labelledby="confirm-browser-heading" className={`${panelClass} grid max-w-md gap-4`}>
            <h2 id="confirm-browser-heading" className="text-lg font-semibold">Confirm this browser</h2>
            <p className="text-sm text-muted-foreground">We ask for an emailed code the first time you use a browser, and every 30 days after that.</p>
            <AdminCodeForm email={account.email} onVerified={refreshSession} />
          </section>
        ) : showSignIn ? (
          <>
            {failure && failure.status !== 401 && <Alert variant="destructive">{failure.message}</Alert>}
            <AdminSignIn onSignedIn={refreshSession} />
          </>
        ) : failure ? <Alert variant="destructive">{failure.message}</Alert> : !data ? (
          <p role="status">Loading platform dashboard…</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Merchant stores', data.counts.stores],
                ['Published stores', data.counts.published],
                ['Active subscriptions', data.counts.activeSubscriptions],
                ['Billing mode', billingModes[data.policy?.mode ?? 'OFF']],
              ].map(([label, value]) => (
                <div className={panelClass} key={label}>
                  <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
                  <dd className="mt-2 text-xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <Tabs value={tab} onValueChange={setTab} className="min-w-0">
              <TabsList className="h-auto max-w-full flex-wrap justify-start text-foreground">
                <TabsTrigger value="overview">Stores</TabsTrigger>
                <TabsTrigger value="billing">Billing settings</TabsTrigger>
                <TabsTrigger value="plans">Plans</TabsTrigger>
                <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
                <TabsTrigger value="invoices">Invoices</TabsTrigger>
                <TabsTrigger value="commissions">Commissions</TabsTrigger>
                <TabsTrigger value="statements">Statements</TabsTrigger>
                <TabsTrigger value="audit">Audit log</TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="grid gap-4">
                {data.heldProblems && data.heldProblems.length > 0 && <HeldProblems items={data.heldProblems} save={save} />}
                <StoreList stores={data.stores} select={pickStore} prepareStatement={pickStatementStore} paginate={(page) => goToPage('stores', page)} search={searchStores} filter={query.q}
                  enrolledMode={data.policy?.mode === 'SUBSCRIPTIONS' && data.scheduledPolicy?.mode !== 'COMMISSION'} save={save} />
              </TabsContent>
              <TabsContent value="billing" className="grid gap-4">
                <BillingPolicyForm key={data.policy?.id ?? 'none'} current={data.policy} scheduled={data.scheduledPolicy} save={save} />
                <BillingSettingsForm settings={data.settings} save={save} />
              </TabsContent>
              <TabsContent value="plans" className="grid gap-4 lg:grid-cols-2">
                <div className="min-w-0 lg:col-span-2"><AccountPlans plans={data.accountPlans} inUse={data.policy?.mode === 'REQUIRED'} /></div>
                <section className={panelClass}>
                  <h2 className="text-lg font-semibold">Optional subscription plans</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Used only in the Optional subscriptions billing mode.</p>
                  <Search id="plan-search" label="Search plans by name" value={query.plan} onSearch={searchPlans} />
                  {data.plans.items.length ? (
                    <ul className="divide-y">
                      {data.plans.items.map((item) => (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                          <div>
                            <p className="font-medium">{item.name}</p>
                            <p className="text-sm">{formatMoney(item.priceCents)} · {cadences[item.cadence]}{item.archivedAt ? ' · Archived' : ''}</p>
                          </div>
                          {!item.archivedAt && <Button type="button" variant="outline" onClick={() => setPlan(item)}>Edit plan</Button>}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted-foreground">No matching plans.</p>}
                  <Pages label="Plan" {...data.plans} onPage={(page) => goToPage('plans', page)} />
                  {currentPlan && <Button type="button" variant="ghost" onClick={() => setPlan(null)}>Create another plan</Button>}
                </section>
                <PlanForm key={currentPlan?.id ?? 'new'} plan={currentPlan ?? null} save={save} />
              </TabsContent>
              <TabsContent value="subscriptions" className="grid gap-4 lg:grid-cols-2">
                <section className={panelClass}>
                  <h2 className="text-lg font-semibold">Subscription records</h2>
                  {data.subscriptions.items.length ? (
                    <ul className="divide-y">
                      {data.subscriptions.items.map((record) => (
                        <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                          <div className="min-w-0">
                            <StoreIdentity store={record.store} />
                            <p className="mt-1 text-sm font-medium">{record.planName}</p>
                            <p className="text-sm">{formatMoney(record.priceCents)} · {cadences[record.cadence]} · {subscriptionStatuses[record.status]}</p>
                            <p className="text-sm text-muted-foreground">Renewal {formatDate(record.renewsAt)} UTC</p>
                          </div>
                          {record.status !== 'CANCELED' && (
                            <Button type="button" variant="outline" onClick={() => { setStore(null); setSubscription(record); }}>Manage record</Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-sm text-muted-foreground">No subscription records.</p>}
                  <Pages label="Subscription" {...data.subscriptions} onPage={(page) => goToPage('subscriptions', page)} />
                </section>
                {store ? (
                  <div className="grid content-start gap-4">
                    <SubscriptionForm key={store.id} store={store} plans={data.plans.items} save={save} />
                    {(data.plans.total > ADMIN_PAGE_SIZE || query.plan) && (
                      <section className={panelClass}>
                        <Search id="subscription-plan-search" label="Filter plan options" value={query.plan} onSearch={searchPlans} />
                        <Pages label="Available plan" {...data.plans} onPage={(page) => goToPage('plans', page)} />
                      </section>
                    )}
                  </div>
                ) : currentSubscription ? (
                  <div key={currentSubscription.id} className="grid content-start gap-4">
                    <UpdateSubscriptionForm record={currentSubscription} save={save} />
                    {currentSubscription.status === 'ACTIVE' && data.policy?.mode === 'SUBSCRIPTIONS' && (
                      <IssueInvoiceForm record={currentSubscription} save={save} />
                    )}
                  </div>
                )
                    : <p className="p-4 text-sm text-muted-foreground">Open Stores to select a merchant for a subscription.</p>}
              </TabsContent>
              <TabsContent value="invoices">
                <section className={panelClass}>
                  <h2 className="text-lg font-semibold">Merchant invoices</h2>
                  {data.invoices.items.length ? (
                    <ul className="divide-y">
                      {data.invoices.items.map((invoice) => {
                        const paid = paidInvoiceCents(invoice.payments);
                        const storeOf = invoice.subscription.store;
                        return (
                          <li key={invoice.id} className="py-3">
                            <div className="mb-2"><StoreIdentity store={storeOf} /></div>
                            <InvoiceSummary invoice={invoice} paymentAction={(payment) => <ReverseInvoicePaymentForm id={payment.id} storeId={storeOf.id} save={save} />} />
                            {!invoice.voidedAt && paid < invoice.priceCents && (
                              <RecordInvoicePaymentForm id={invoice.id} storeId={storeOf.id} balance={invoice.priceCents - paid} save={save} />
                            )}
                            {!invoice.voidedAt && paid === 0 && <VoidInvoiceForm id={invoice.id} storeId={storeOf.id} save={save} />}
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className="text-sm text-muted-foreground">No invoices recorded.</p>}
                  <Pages label="Invoice" {...data.invoices} onPage={(page) => goToPage('invoices', page)} />
                </section>
              </TabsContent>
              <TabsContent value="commissions">
                <section className={panelClass}>
                  <h2 className="text-lg font-semibold">Commission ledger</h2>
                  <form onSubmit={filterCommissions} className="my-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="space-y-1">
                      <Label htmlFor="commission-store">Store or wallet</Label>
                      <Input id="commission-store" name="commissionStore" type="search" maxLength={100} defaultValue={query.commissionStore} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="commission-asset">Asset</Label>
                      <select id="commission-asset" name="commissionAsset" defaultValue={query.commissionAsset ?? ''} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">All assets</option>
                        <option value="XLM">XLM</option>
                        <option value="USDC">USDC</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="commission-from">Paid from (UTC)</Label>
                      <Input id="commission-from" name="commissionFrom" type="date" defaultValue={query.commissionFrom} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="commission-to">Paid through (UTC)</Label>
                      <Input id="commission-to" name="commissionTo" type="date" defaultValue={query.commissionTo} />
                    </div>
                    <Button type="submit" variant="outline" className="justify-self-start">Filter commissions</Button>
                  </form>
                  <CommissionEntries entries={data.commissions.items} totals={data.commissionTotals} showStores />
                  <Pages label="Commission" {...data.commissions} onPage={(page) => goToPage('commissions', page)} />
                </section>
              </TabsContent>
              <TabsContent value="statements" className={panelClass}>
                <CommissionStatements key={accountId} admin previewStore={statementStore} />
              </TabsContent>
              <TabsContent value="audit">
                <section className={panelClass}>
                  <h2 className="text-lg font-semibold">Billing audit log</h2>
                  {data.audit.items.length ? (
                    <ul className="divide-y">
                      {data.audit.items.map((entry) => (
                        <li key={entry.id} className="break-words py-3">
                          <p className="font-medium">{entry.action}</p>
                          <p className="text-sm">{entry.reason}</p>
                          <p className="break-all text-xs text-muted-foreground">{auditTime.format(new Date(entry.createdAt))} UTC · {entry.actor}</p>
                          <details className="mt-1 text-xs">
                            <summary>Change details</summary>
                            <dl>
                              <div><dt className="inline">Record ID </dt><dd className="inline font-mono">{entry.targetId}</dd></div>
                              {Object.entries(entry.details).map(([key, value]) => (
                                <div key={key}><dt className="inline">{key.replace(/([a-z])([A-Z])/g, '$1 $2')} </dt><dd className="inline">{value ?? '—'}</dd></div>
                              ))}
                            </dl>
                          </details>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-sm text-muted-foreground">No changes recorded.</p>}
                  <Pages label="Audit log" {...data.audit} onPage={(page) => goToPage('audit', page)} />
                </section>
              </TabsContent>
            </Tabs>
          </>
        )}
      </main>
      <Dialog open={askingForCode} onOpenChange={(open) => { if (!open) answerCode(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm it&apos;s you</DialogTitle>
            <DialogDescription>This change needs an emailed code from the last 15 minutes. It is saved once you enter the code.</DialogDescription>
          </DialogHeader>
          {account?.email && <AdminCodeForm email={account.email} onVerified={() => answerCode(true)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
