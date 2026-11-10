'use client';

import React from 'react';
import { RowSource, StoreComponent, StorePage } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { MAX_LABEL, MAX_PICKED, MAX_ROW_LIMIT, MAX_TITLE, ROW_LIMITS, ROW_SOURCES } from '@/lib/storeContent';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Choice, TextField, labelClass } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'PRODUCT_ROW' }>;
  pages: StorePage[];
  products: ProductDTO[];
  onChange: (component: StoreComponent) => void;
}

const SOURCE_LABELS: Record<RowSource, string> = { all: 'All products', picked: 'Products I pick' };
const LIMIT_LABELS: Record<number, string> = Object.fromEntries(ROW_LIMITS.map((n) => [n, String(n)]));

export const ProductRowSettings = ({ component, products, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  // Ids of deleted products can never be unticked, so they neither count nor survive a toggle.
  const existing = new Set(products.map((p) => p.id));
  const live = props.productIds.filter((id) => existing.has(id));
  const atLimit = live.length >= MAX_PICKED;
  // Pick order is tick order: a new pick goes last, unticking drops only that id.
  // A box only exists while the list has products, so an empty list never rewrites the picks.
  const toggle = (id: string, on: boolean) => {
    const rest = live.filter((p) => p !== id);
    set({ productIds: on ? [...rest, id] : rest });
  };
  return (
    <>
      <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => set({ heading })} />
      <Choice id={fid('source')} label="Source" value={props.source} options={ROW_SOURCES} labels={SOURCE_LABELS} onChange={(source) => set({ source })} />
      {props.source === 'picked' && (
        <fieldset className="min-w-0">
          <legend className={labelClass}>Products to show</legend>
          {products.length === 0 ? (
            <p className="text-xs text-slate-600">No products yet</p>
          ) : (
            <>
              <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-md border border-slate-200 p-2">
                {products.map((product) => {
                  const checked = live.includes(product.id);
                  const id = fid(`pick-${product.id}`);
                  return (
                    <li key={product.id} className="flex items-start gap-2">
                      <input
                        id={id}
                        type="checkbox"
                        checked={checked}
                        disabled={!checked && atLimit}
                        onChange={(e) => toggle(product.id, e.target.checked)}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <label htmlFor={id} className="min-w-0 break-words text-sm text-slate-700">
                        {`${product.name}, ${product.priceAmount} ${product.priceAssetCode}`}
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1 text-xs text-slate-600">
                {atLimit ? `Limit of ${MAX_PICKED} reached. ` : ''}
                {live.length} of {MAX_PICKED} picked, shown in the order you pick them.
              </p>
            </>
          )}
        </fieldset>
      )}
      <Choice id={fid('limit')} label="Number of products" value={props.limit} options={ROW_LIMITS} labels={LIMIT_LABELS} onChange={(limit) => set({ limit: Math.min(MAX_ROW_LIMIT, limit) })} />
      <div className="flex items-center gap-2">
        <Switch id={fid('see-all')} checked={props.showSeeAll} onCheckedChange={(showSeeAll) => set({ showSeeAll })} />
        <Label htmlFor={fid('see-all')} className="text-sm text-slate-700">Show a See all link</Label>
      </div>
      <TextField id={fid('see-all-label')} label="See all label" value={props.seeAllLabel} max={MAX_LABEL} onChange={(seeAllLabel) => set({ seeAllLabel })} />
    </>
  );
};
