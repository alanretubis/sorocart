'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AdminForm, type SaveBilling } from '@/components/admin/BillingForms';
import { StoreIdentity } from '@/components/admin/StoreIdentity';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ownerFetch } from '@/lib/ownerFetch';
import { formatDate, type BillingStore } from '@/lib/platformAdmin/view';

type Totals = { assetCode: string; fees: string; credits: string; carried: string; netAmount: string };
type StoreFields = { storeId: string; storeName: string | null; handle: string | null; wallet: string };
type Preview = Totals & StoreFields & { token: string; month: string; lineCount: number; lines: Line[] };
type Statement = Totals & StoreFields & {
  id: string; periodStart: string; issuedAt: string;
  paid: string; due: string; status: string;
  payments: { id: string; amount: string; reference: string; receivedOn: string; reversedAt: string | null }[];
};
type Line = { id: string; amount: string; orderNumber: number; transactionHash: string; postedAt: string };
type StatementPage = { statements: Statement[]; page: number; hasNext: boolean };

type FetchOptions = Parameters<typeof ownerFetch>[2];

// accountId: the account an owner's read is for; undefined on the admin pages, which work as the admin session.
async function fetchJson<T>(accountId: string | undefined, url: string, options?: FetchOptions): Promise<T> {
  const init = { ...options, cache: 'no-store' as const };
  const response = await (accountId === undefined ? fetch(url, init) : ownerFetch(accountId, url, init));
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Commission statements are temporarily unavailable.');
  return result;
}

function StatementTotals({ totals }: { totals: Totals }) {
  const asset = totals.assetCode;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
      {[
        ['Fees', totals.fees], ['Refund credits', totals.credits],
        ['Carried credit', totals.carried], ['Statement total', totals.netAmount],
      ].map(([name, value]) => (
        <div key={name} className="min-w-0">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="break-words font-medium">{value} {asset}</dd>
        </div>
      ))}
    </dl>
  );
}

function StatementLineList({ lines, asset }: { lines: Line[]; asset: string }) {
  return (
    <ul className="divide-y text-sm">
      {lines.map((line) => (
        <li key={line.id} className="space-y-1 py-2">
          <p>{line.amount.startsWith('-') ? 'Refund credit' : 'Commission fee'} · Order #{line.orderNumber} · {line.amount} {asset}</p>
          <p className="text-muted-foreground">{formatDate(line.postedAt)} UTC</p>
          <p className="break-all font-mono text-xs text-muted-foreground">{line.transactionHash}</p>
        </li>
      ))}
    </ul>
  );
}

function StatementDisclosure({ label, children, onOpen }: { label: string; children: ReactNode; onOpen?: () => void }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 max-w-full whitespace-normal"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => {
          if (!expanded) onOpen?.();
          setExpanded(!expanded);
        }}
      >{label}</Button>
      <div id={id} hidden={!expanded} className="pt-2">{children}</div>
    </div>
  );
}

const identity = ({ storeName, handle, wallet }: StoreFields) => ({ name: storeName, handle, user: { publicKey: wallet, email: null } });

// `store` is the store the admin chose under Stores → Prepare statement; a statement is always for one store.
function StatementPreview({ store, post, refresh }: {
  store: BillingStore | null;
  post: (input: Record<string, string>) => Promise<Preview>;
  refresh: () => void;
}) {
  const [draft, setDraft] = useState<Preview | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const now = new Date();
  const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);

  useEffect(() => {
    if (!draft) return;
    const heading = previewHeading.current;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  }, [draft]);

  async function submitPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !store) return;
    const data = new FormData(event.currentTarget);
    setDraft(null);
    setError('');
    setNotice('');
    setPending(true);
    try {
      setDraft(await post({
        action: 'preview', storeId: store.id, month: String(data.get('month')), asset: String(data.get('asset')),
      }));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not preview this statement.');
    } finally {
      setPending(false);
    }
  }

  async function issue(values: Record<string, string>) {
    if (!draft) return;
    await post({ ...values, storeId: draft.storeId, month: draft.month, asset: draft.assetCode, token: draft.token });
    setDraft(null);
    setNotice('Statement issued.');
    refresh();
  }

  if (!store) {
    return (
      <div className="space-y-3 rounded-lg border p-4">
        <h3 className="font-semibold">New commission statement</h3>
        <p className="text-sm text-muted-foreground">Open Stores and choose Prepare statement on a store.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="font-semibold">New commission statement</h3>
      <div className="text-sm"><StoreIdentity store={store} /></div>
      <form onSubmit={(event) => { void submitPreview(event); }} onChange={() => setDraft(null)} className="space-y-3">
        <fieldset disabled={pending} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="statement-month">Billing month (UTC)</Label>
            <Input id="statement-month" name="month" type="month" defaultValue={lastMonth} max={lastMonth} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="statement-asset">Statement asset</Label>
            <select id="statement-asset" name="asset" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option>XLM</option><option>USDC</option>
            </select>
          </div>
        </fieldset>
        <Button type="submit" variant="outline" disabled={pending}>{pending ? 'Preparing preview…' : 'Preview statement'}</Button>
      </form>
      {error && <Alert variant="destructive">{error}</Alert>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {draft && (
        <div className="space-y-3 border-t pt-3">
          <h4 ref={previewHeading} tabIndex={-1} className="scroll-mt-4 font-medium [overflow-wrap:anywhere]">{draft.storeName || draft.handle || draft.wallet} · {draft.month} · {draft.lineCount} entries</h4>
          <StatementTotals totals={draft} />
          <StatementDisclosure key={draft.token} label="Preview statement lines">
            <StatementLineList lines={draft.lines} asset={draft.assetCode} />
          </StatementDisclosure>
          <AdminForm key={draft.token} title="Issue this statement" action="issue" submit="Issue statement" save={issue} />
        </div>
      )}
    </div>
  );
}

function StatementLines({ accountId, endpoint, id, asset, storeQuery = '' }: { accountId?: string; endpoint: string; id: string; asset: string; storeQuery?: string }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function open() {
    if (lines || pending) return;
    setPending(true);
    setError('');
    try {
      const result = await fetchJson<{ lines: Line[] }>(accountId, `${endpoint}?id=${encodeURIComponent(id)}${storeQuery}`);
      setLines(result.lines);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not load statement lines.');
    } finally {
      setPending(false);
    }
  }

  return (
    <StatementDisclosure label="Statement lines" onOpen={() => { void open(); }}>
      {pending && <p role="status" className="text-sm">Loading statement lines…</p>}
      {error && <Alert variant="destructive">{error}</Alert>}
      {lines && <StatementLineList lines={lines} asset={asset} />}
    </StatementDisclosure>
  );
}

function StatementCard({ accountId, statement, endpoint, save, storeQuery }: { accountId?: string; statement: Statement; endpoint: string; save?: SaveBilling; storeQuery?: string }) {
  const { assetCode, id } = statement;
  return (
    <li className="space-y-3 rounded-lg border p-4">
      <div>
        <h4 className="text-sm font-semibold">{statement.periodStart.slice(0, 7)} · {assetCode} · {statement.status}</h4>
        {save && <div className="text-sm"><StoreIdentity store={identity(statement)} /></div>}
        <p className="text-sm text-muted-foreground">Issued {formatDate(statement.issuedAt)} UTC</p>
      </div>
      <StatementTotals totals={statement} />
      {statement.status !== 'Credit carried forward' && <p className="text-sm">Recorded payments {statement.paid} {assetCode} · Balance due {statement.due} {assetCode}</p>}
      <StatementLines accountId={accountId} endpoint={endpoint} id={id} asset={assetCode} storeQuery={storeQuery} />
      {statement.payments.length > 0 && (
        <StatementDisclosure label="Payment history">
          <ul className="divide-y text-sm">
            {statement.payments.map((payment) => (
              <li key={payment.id} className="space-y-1 py-2">
                <p className="break-words">{payment.reference} · {payment.amount} {assetCode}</p>
                <p className="text-muted-foreground">Received {formatDate(payment.receivedOn)} UTC</p>
                {payment.reversedAt ? <p>Reversed {formatDate(payment.reversedAt)} UTC</p> : save && (
                  <StatementDisclosure label="Reverse this payment">
                    <AdminForm title="Reverse statement payment" action="reversePayment" recordId={payment.id} storeId={statement.storeId} submit="Reverse payment" save={save} />
                  </StatementDisclosure>
                )}
              </li>
            ))}
          </ul>
        </StatementDisclosure>
      )}
      {save && statement.due !== '0' && (
        <StatementDisclosure label="Record a received payment">
          <div className="rounded-md border p-3">
            <AdminForm title="Record statement payment" action="recordPayment" recordId={id} storeId={statement.storeId} submit="Record payment" save={save}>
              <Label htmlFor={`amount-${id}`}>Amount received ({assetCode})</Label>
              <Input id={`amount-${id}`} name="amount" inputMode="decimal" required maxLength={31} />
              <Label htmlFor={`reference-${id}`}>Payment reference</Label>
              <Input id={`reference-${id}`} name="reference" maxLength={120} required />
              <Label htmlFor={`received-${id}`}>Received date (UTC)</Label>
              <Input id={`received-${id}`} name="receivedOn" type="date" max={new Date().toISOString().slice(0, 10)} required />
            </AdminForm>
          </div>
        </StatementDisclosure>
      )}
    </li>
  );
}

// accountId (owner only): the account whose stores the page shows.
// storeId (owner only): the store whose statements to read; null or omitted means the owner's first store.
// previewStore (admin only): the store a new statement is prepared for; null until the admin chooses one.
export function CommissionStatements({ admin = false, accountId, storeId = null, previewStore = null }:
  | { admin: true; accountId?: undefined; storeId?: undefined; previewStore: BillingStore | null }
  | { admin?: false; accountId: string; storeId?: string | null; previewStore?: undefined }) {
  const endpoint = admin ? '/api/admin/statements' : '/api/store/billing/statements';
  const storeQuery = !admin && storeId ? `&storeId=${encodeURIComponent(storeId)}` : '';
  const [view, setView] = useState<StatementPage | null>(null);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const refresh = () => setVersion((version) => version + 1);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void fetchJson<StatementPage>(accountId, `${endpoint}?page=${page}${storeQuery}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setView(result); })
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [accountId, endpoint, page, version, storeQuery]);

  async function post<T>(input: Record<string, string>) {
    return fetchJson<T>(accountId, endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });
  }

  const save: SaveBilling | undefined = admin ? async (values) => { await post(values); refresh(); } : undefined;
  const current = view?.page === page ? view : null;
  return (
    <section aria-label="Commission statements" className="space-y-3">
      <h3 className="font-semibold">Commission statements</h3>
      {admin && <StatementPreview key={previewStore?.id ?? 'none'} store={previewStore} post={post<Preview>} refresh={() => { setPage(1); refresh(); }} />}
      {error && (
        <div className="space-y-2">
          <Alert variant="destructive">{error}</Alert>
          <Button type="button" variant="outline" onClick={refresh}>Refresh statements</Button>
        </div>
      )}
      {!current && !error && <p role="status" className="text-sm text-muted-foreground">Loading statements…</p>}
      {current && (
        <>
          {current.statements.length ? (
            <ul className="space-y-3">
              {current.statements.map((statement) => <StatementCard key={statement.id} {...{ accountId, statement, endpoint, save, storeQuery }} />)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">No commission statements have been issued.</p>}
          {(current.page > 1 || current.hasNext) && (
            <nav aria-label="Statement pages" className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setPage(page - 1)} disabled={page <= 1}>Previous</Button>
              <span className="text-sm">Page {page}</span>
              <Button type="button" variant="outline" onClick={() => setPage(page + 1)} disabled={!current.hasNext}>Next</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
