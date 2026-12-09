'use client';

import React from 'react';
import { StoreComponent, StorePage } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { GRID_LIMIT_MAX, GRID_LIMIT_MIN, GridSort, GridSource, categoryKey, categoryOptions, normalizeCollection } from '@/lib/productCollections';
import { Input } from '@/components/ui/input';
import { GRID_COLUMNS, MAX_TITLE } from '@/lib/storeContent';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TextField, fieldClass, labelClass } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'PRODUCT_GRID' }>;
  pages: StorePage[];
  products?: ProductDTO[];
  onChange: (component: StoreComponent) => void;
}

export const ProductGridSettings = ({ component, products = [], onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  // Draft text lets someone type past an invalid value without losing the saved one.
  const [limitText, setLimitText] = React.useState(props.limit === undefined ? '' : String(props.limit));
  // Default stores no key at all, so the grid keeps its original columns.
  const setColumns = (value: string) => {
    const columns = GRID_COLUMNS.find((c) => String(c) === value);
    const next = { ...props };
    if (columns === undefined) delete next.columns;
    else next.columns = columns;
    onChange({ ...component, props: next });
  };
  const settings = normalizeCollection(props);
  const source: GridSource = settings.source ?? 'all';
  const options = categoryOptions(products);
  const savedKey = settings.category === undefined ? undefined : categoryKey(settings.category);
  // A saved category with no products stays selectable so it is never silently replaced.
  const missing = settings.category !== undefined && !options.some((o) => o.key === savedKey);
  // Settings are rewritten from the normalized view so malformed legacy keys are dropped on edit.
  const update = (patch: Record<string, unknown>) => {
    const rest: Record<string, unknown> = { ...props };
    for (const k of ['source', 'category', 'sort', 'limit']) delete rest[k];
    const merged = { ...settings, ...patch } as Record<string, unknown>;
    for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
    onChange({ ...component, props: { ...rest, ...merged } as unknown as typeof props });
  };
  const setSource = (value: string) => {
    if (value === 'featured') update({ source: 'featured', category: undefined });
    else if (value === 'category') update({ source: 'category', category: settings.category ?? options[0]?.label });
    else update({ source: undefined, category: undefined });
  };
  // Blank removes the limit. An invalid value keeps the last saved one, so a typo never silently uncaps the grid.
  const setLimit = (value: string) => {
    if (value.trim() === '') return update({ limit: undefined });
    const n = Number(value);
    if (Number.isInteger(n) && n >= GRID_LIMIT_MIN && n <= GRID_LIMIT_MAX) update({ limit: n });
  };
  const SORT_LABELS: Record<GridSort, string> = { default: 'Default order', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', name: 'Name', newest: 'Newest first' };
  const limitInvalid = limitText !== '' && (!Number.isInteger(Number(limitText)) || Number(limitText) < GRID_LIMIT_MIN || Number(limitText) > GRID_LIMIT_MAX);
  return (
    <>
      <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
      <div className="flex items-center gap-2">
        <Switch
          id={fid('search')}
          checked={props.showSearch}
          onCheckedChange={(showSearch) => onChange({ ...component, props: { ...props, showSearch } })}
        />
        <Label htmlFor={fid('search')} className="text-sm text-slate-700">Show search box</Label>
      </div>
      <div>
        <Label htmlFor={fid('columns')} className={labelClass}>Columns</Label>
        <Select value={props.columns === undefined ? 'default' : String(props.columns)} onValueChange={setColumns}>
          <SelectTrigger id={fid('columns')} className={fieldClass}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Default</SelectItem>
            {GRID_COLUMNS.map((c) => (
              <SelectItem key={c} value={String(c)}>{`${c} columns`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label htmlFor={fid('source')} className={labelClass}>Products shown</Label>
        <Select value={source} onValueChange={setSource}>
          <SelectTrigger id={fid('source')} className={fieldClass}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All products</SelectItem>
            <SelectItem value="featured">Featured products</SelectItem>
            <SelectItem value="category">One category</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {source === 'category' && (
        <div>
          <Label htmlFor={fid('category')} className={labelClass}>Category</Label>
          <Select value={settings.category === undefined ? '' : (options.find((o) => o.key === savedKey)?.label ?? settings.category)} onValueChange={(category) => update({ category })}>
            <SelectTrigger id={fid('category')} className={fieldClass}><SelectValue placeholder="Choose a category" /></SelectTrigger>
            <SelectContent>
              {options.map((o) => <SelectItem key={o.key} value={o.label}>{o.label}</SelectItem>)}
              {missing && settings.category && <SelectItem value={settings.category}>{`${settings.category} (no products)`}</SelectItem>}
            </SelectContent>
          </Select>
          {options.length === 0 && <p className="mt-1 text-xs text-slate-500">Give products a category in Products to choose one here.</p>}
        </div>
      )}
      <div>
        <Label htmlFor={fid('sort')} className={labelClass}>Order</Label>
        <Select value={settings.sort ?? 'default'} onValueChange={(v) => update({ sort: v === 'default' ? undefined : v })}>
          <SelectTrigger id={fid('sort')} className={fieldClass}><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(SORT_LABELS) as GridSort[]).map((s) => <SelectItem key={s} value={s}>{SORT_LABELS[s]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label htmlFor={fid('limit')} className={labelClass}>Maximum products (optional)</Label>
        <Input
          id={fid('limit')}
          type="number"
          inputMode="numeric"
          min={GRID_LIMIT_MIN}
          max={GRID_LIMIT_MAX}
          step={1}
          value={limitText}
          aria-invalid={limitInvalid}
          aria-describedby={fid('limit-hint')}
          className={fieldClass}
          onChange={(e) => { setLimitText(e.target.value); setLimit(e.target.value); }}
        />
        <p id={fid('limit-hint')} className={`mt-1 text-xs ${limitInvalid ? 'text-red-700' : 'text-slate-500'}`}>
          {limitInvalid ? `Enter a whole number from ${GRID_LIMIT_MIN} to ${GRID_LIMIT_MAX}, or leave blank for no limit.` : `Whole number from ${GRID_LIMIT_MIN} to ${GRID_LIMIT_MAX}. Blank shows every match.`}
        </p>
      </div>
    </>
  );
};
