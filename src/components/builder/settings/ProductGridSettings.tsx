'use client';

import React from 'react';
import { StoreComponent, StorePage } from '@/types/store';
import { GRID_COLUMNS, MAX_TITLE } from '@/lib/storeContent';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TextField, fieldClass, labelClass } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'PRODUCT_GRID' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const ProductGridSettings = ({ component, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  // Default stores no key at all, so the grid keeps its original columns.
  const setColumns = (value: string) => {
    const columns = GRID_COLUMNS.find((c) => String(c) === value);
    const next = { ...props };
    if (columns === undefined) delete next.columns;
    else next.columns = columns;
    onChange({ ...component, props: next });
  };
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
    </>
  );
};
