'use client';

import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';
import type { ProductDTO } from '@/types/product';
import type { DiscountView } from '@/lib/discounts/store';

const BASE_ASSETS = ['XLM', 'USDC'];
const ANY = 'any';
const LOAD_ERROR = "Couldn't load your discount codes.";

async function send(accountId: string, url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await ownerFetch(accountId, url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}

const messageOf = (data: Record<string, unknown>, fallback: string) => (typeof data.error === 'string' && data.error ? data.error : fallback);

// End of the chosen day in the browser's time zone.
function endOfDay(value: string): string {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
}

function terms(code: DiscountView): string {
  const off = code.kind === 'PERCENT' ? `${code.percent}% off` : `${code.amount} ${code.assetCode} off`;
  const parts = [off];
  if (code.kind === 'PERCENT' && code.assetCode) parts.push(`${code.assetCode} orders only`);
  if (code.minTotal) parts.push(`min. order ${code.minTotal} ${code.assetCode}`);
  if (code.expiresAt) parts.push(`expires ${new Date(code.expiresAt).toLocaleDateString()}`);
  if (code.oncePerShopper) parts.push('once per shopper');
  return parts.join(' · ');
}

// XLM and USDC first, then the other currencies the owner prices products in.
function currencyOptions(products: Pick<ProductDTO, 'priceAssetCode'>[]): string[] {
  const extra = new Set(products.map((p) => p.priceAssetCode.trim().toUpperCase()).filter((c) => c && !BASE_ASSETS.includes(c)));
  return [...BASE_ASSETS, ...Array.from(extra).sort()];
}

// accountId: the account whose codes these are. storeId: the store whose codes these are (null: the owner's first store). The page remounts the panel
// (key) when it changes, so nothing from one store's form or list shows in another's.
export function DiscountsPanel({ accountId, products = [], storeId = null }: { accountId: string; products?: Pick<ProductDTO, 'priceAssetCode'>[]; storeId?: string | null }) {
  const store = storeId ? { storeId } : {};
  const assets = currencyOptions(products);
  const [codes, setCodes] = useState<DiscountView[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [kind, setKind] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [percent, setPercent] = useState('');
  const [amount, setAmount] = useState('');
  const [assetCode, setAssetCode] = useState('');
  const [minTotal, setMinTotal] = useState('');
  const [expires, setExpires] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [oncePerShopper, setOncePerShopper] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { ok, data } = await send(accountId, storeId ? `/api/store/discounts?storeId=${encodeURIComponent(storeId)}` : '/api/store/discounts', 'GET');
        if (cancelled) return;
        if (!ok || !Array.isArray(data.discounts)) { setListError(isAccountChanged(data) ? ACCOUNT_CHANGED_MESSAGE : LOAD_ERROR); return; }
        setCodes(data.discounts as DiscountView[]);
      } catch {
        if (!cancelled) setListError(LOAD_ERROR);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [accountId, storeId]);

  const changeKind = (next: 'PERCENT' | 'FIXED') => {
    setKind(next);
    // A fixed code needs a currency; "any" only means something for a percent code.
    if (next === 'FIXED' && assetCode === ANY) setAssetCode('');
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const body: Record<string, unknown> = { code, kind, oncePerShopper };
    if (kind === 'PERCENT') body.percent = percent.trim() === '' ? undefined : Number(percent);
    else body.amount = amount.trim();
    if (assetCode && assetCode !== ANY) body.assetCode = assetCode;
    if (minTotal.trim()) body.minTotal = minTotal.trim();
    if (expires) body.expiresAt = endOfDay(expires);
    if (maxUses.trim()) body.maxUses = Number(maxUses);
    setSaving(true);
    try {
      const { ok, data } = await send(accountId, '/api/store/discounts', 'POST', { ...body, ...store });
      const created = data.discount as DiscountView | undefined;
      if (!ok || !created) { setFormError(messageOf(data, "Couldn't create the code.")); return; }
      setCodes((list) => [created, ...list]);
      setCode(''); setPercent(''); setAmount(''); setAssetCode(''); setMinTotal(''); setExpires(''); setMaxUses(''); setOncePerShopper(false);
      toast.success(`Code ${created.code} created`);
    } catch {
      setFormError("Couldn't create the code.");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item: DiscountView) => {
    setListError(null);
    setBusyId(item.id);
    try {
      const { ok, data } = await send(accountId, `/api/store/discounts/${encodeURIComponent(item.id)}`, 'PATCH', { active: !item.active, ...store });
      const updated = data.discount as DiscountView | undefined;
      if (!ok || !updated) { setListError(messageOf(data, "Couldn't change the code.")); return; }
      setCodes((list) => list.map((c) => (c.id === updated.id ? updated : c)));
    } catch {
      setListError("Couldn't change the code.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <form onSubmit={create} className="space-y-4" noValidate>
        <h2 className="text-lg font-semibold">New code</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="discount-code">Code</Label>
            <Input id="discount-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className="mt-1" />
          </div>
          <div>
            <Label htmlFor="discount-kind">Type</Label>
            <Select value={kind} onValueChange={(v) => changeKind(v === 'FIXED' ? 'FIXED' : 'PERCENT')}>
              <SelectTrigger id="discount-kind" className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="PERCENT">Percent off</SelectItem>
                <SelectItem value="FIXED">Fixed amount</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {kind === 'PERCENT' ? (
            <div>
              <Label htmlFor="discount-percent">Percent off</Label>
              <Input id="discount-percent" type="number" inputMode="numeric" min={1} max={99} step={1} value={percent} onChange={(e) => setPercent(e.target.value)} className="mt-1" />
            </div>
          ) : (
            <div>
              <Label htmlFor="discount-amount">Amount off</Label>
              <Input id="discount-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1" />
            </div>
          )}
          <div>
            <Label htmlFor="discount-asset">Currency</Label>
            {/* An empty string (not undefined) puts the placeholder back after the form is cleared. */}
            <Select value={assetCode} onValueChange={setAssetCode}>
              <SelectTrigger id="discount-asset" className="mt-1"><SelectValue placeholder={kind === 'FIXED' ? 'Choose currency' : 'Any currency'} /></SelectTrigger>
              <SelectContent>
                {kind === 'PERCENT' && <SelectItem value={ANY}>Any currency</SelectItem>}
                {assets.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="discount-min">Minimum order (optional)</Label>
            <Input id="discount-min" inputMode="decimal" value={minTotal} onChange={(e) => setMinTotal(e.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="discount-expires">Expires (optional)</Label>
            <Input id="discount-expires" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="discount-max">Uses limit (optional)</Label>
            <Input id="discount-max" type="number" inputMode="numeric" min={1} step={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className="mt-1" />
          </div>
          <div className="flex items-center gap-2 self-end pb-2">
            <Switch id="discount-once" checked={oncePerShopper} onCheckedChange={setOncePerShopper} />
            <Label htmlFor="discount-once">Once per shopper</Label>
          </div>
        </div>
        {formError && <p role="alert" className="text-sm font-medium text-red-600">{formError}</p>}
        <Button type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create code'}</Button>
      </form>

      <section aria-labelledby="discount-list-heading">
        <h2 id="discount-list-heading" className="mb-3 text-lg font-semibold">Your codes</h2>
        {listError && <p role="alert" className="mb-3 text-sm font-medium text-red-600">{listError}</p>}
        {loading ? (
          <p className="text-sm text-slate-600">Loading…</p>
        ) : codes.length === 0 ? (
          <p className="text-sm text-slate-600">No codes yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {codes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="break-all font-mono font-semibold">{c.code}</p>
                  <p className="break-words text-sm text-slate-600">{terms(c)}</p>
                  <p className="text-sm text-slate-600">
                    <span>{c.active ? 'Active' : 'Inactive'}</span>
                    {' · '}
                    <span>{c.maxUses !== null ? `Used ${c.usedCount} of ${c.maxUses}` : `Used ${c.usedCount}`}</span>
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={busyId === c.id} onClick={() => { void toggle(c); }}>
                  {c.active ? 'Deactivate' : 'Reactivate'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
