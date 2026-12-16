'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { StoreSummary } from '@/hooks/useSelectedStore';
import { CreateStoreDialog } from './CreateStoreDialog';
import { cn } from '@/lib/utils';

export const STORE_LIMIT_MESSAGE = 'You have reached the store limit for your account.';
const CREATE = '__create-store__';

interface Props {
  // The account these stores belong to.
  accountId: string;
  stores: StoreSummary[];
  storeId: string | null;
  limit: number;
  limitMessage?: string;
  onSelect: (id: string) => void;
  onCreated: (store: StoreSummary) => void;
  // Runs before Create store opens and calls `open` when it may (the builder first deals with unsaved edits).
  onBeforeCreate?: (open: () => void) => void;
}

// A store's label: its name, or its handle while it has none (a first store made by a first save).
export const storeLabel = (store: StoreSummary): string => store.name.trim() || store.handle;

// The owner's stores and Create store. From sm up a disclosure listing each store with its address;
// on phones it collapses to a Select whose last entry opens Create store. Hidden until the owner has a
// store: a wallet's first store is made by its first save.
export function StoreSwitcher({ accountId, stores, storeId, limit, limitMessage = STORE_LIMIT_MESSAGE, onSelect, onCreated, onBeforeCreate }: Props) {
  const limitId = useId();
  const [creating, setCreating] = useState(false);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const atLimit = stores.length >= limit;
  const current = stores.find((s) => s.id === storeId) ?? null;

  useEffect(() => {
    const closeOnOutside = (event: Event) => {
      const menu = disclosure.current;
      const target = event.target;
      if (!menu?.open || !(target instanceof Element) || menu.contains(target)) return;
      if (target.closest('[role="dialog"]')) return;
      menu.open = false;
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('focusin', closeOnOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('focusin', closeOnOutside);
    };
  }, []);

  if (stores.length === 0) return null;

  const choose = (id: string) => {
    if (disclosure.current) disclosure.current.open = false;
    if (id !== storeId) onSelect(id);
  };
  const startCreate = () => {
    if (atLimit) return;
    if (disclosure.current) disclosure.current.open = false;
    if (onBeforeCreate) onBeforeCreate(() => setCreating(true));
    else setCreating(true);
  };

  return (
    <>
      <details ref={disclosure} data-store-switcher="" className="relative hidden sm:block" onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.open = false;
        trigger.current?.focus();
      }}>
        <summary ref={trigger} className="flex h-9 max-w-48 cursor-pointer list-none items-center gap-1 rounded-md border border-input bg-white px-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800">
          <span className="sr-only">Store: </span>
          <span className="truncate">{current ? storeLabel(current) : 'Choose a store'}</span>
          <span aria-hidden="true">▾</span>
        </summary>
        <div className="absolute left-0 top-full z-20 mt-1 w-64 space-y-2 rounded-lg border border-slate-200 bg-white p-2 text-slate-900 shadow-lg">
          <ul aria-label="Your stores" className="max-h-[min(18rem,40dvh)] space-y-1 overflow-y-auto overscroll-contain">
            {stores.map((store) => {
              const selected = store.id === storeId;
              return (
                <li key={store.id}>
                  <button type="button" aria-current={selected ? 'true' : undefined} onClick={() => choose(store.id)}
                    className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', selected && 'bg-slate-100 font-semibold')}>
                    <Check aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
                    <span className="min-w-0">
                      <span className="block truncate">{storeLabel(store)}</span>
                      {store.name.trim() && <span className="block truncate text-xs font-normal text-slate-600">{store.handle}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-slate-200 pt-2">
            <Button type="button" variant="outline" size="sm" className="w-full justify-start" disabled={atLimit}
              aria-describedby={atLimit ? limitId : undefined} onClick={startCreate}>
              <Plus aria-hidden="true" className="size-4" />Create store
            </Button>
            {atLimit && <p id={limitId} className="mt-2 text-xs leading-5 text-slate-600">{limitMessage}</p>}
          </div>
        </div>
      </details>
      <div className="min-w-0 sm:hidden">
        <Select value={storeId ?? ''} onValueChange={(value) => { if (value === CREATE) startCreate(); else choose(value); }}>
          <SelectTrigger aria-label="Store" className="h-9 w-auto min-w-0 max-w-36 gap-1 bg-white px-2 text-sm font-semibold text-slate-900 dark:bg-slate-900 dark:text-slate-100">
            <SelectValue placeholder="Choose a store" />
          </SelectTrigger>
          <SelectContent>
            {stores.map((store) => <SelectItem key={store.id} value={store.id}>{storeLabel(store)}</SelectItem>)}
            <SelectSeparator />
            <SelectItem value={CREATE} disabled={atLimit}>Create store</SelectItem>
            {atLimit && <p className="max-w-60 px-2 py-1.5 text-xs leading-5 text-slate-600">{limitMessage}</p>}
          </SelectContent>
        </Select>
      </div>
      <CreateStoreDialog accountId={accountId} open={creating} onOpenChange={setCreating} onCreated={(store) => { setCreating(false); onCreated(store); }} returnFocus={trigger} />
    </>
  );
}
