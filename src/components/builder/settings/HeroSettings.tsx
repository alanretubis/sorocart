'use client';

import React from 'react';
import { StarterImagePicker } from '../StarterImagePicker';
import { StoreComponent, StorePage } from '@/types/store';
import { MAX_SUBTITLE, MAX_TITLE, MAX_LABEL, resolveLink } from '@/lib/storeContent';
import { LinkPicker } from '../LinkPicker';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AddressField, TextField, fieldClass, labelClass } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'HERO' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const HeroSettings = ({ component, pages, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  // An empty (or blank) address stores no key at all.
  const setImageUrl = (value: string) => {
    const next = { ...props };
    if (value.trim() === '') delete next.imageUrl;
    else next.imageUrl = value;
    onChange({ ...component, props: next });
  };
  const hiddenButton = props.buttonLabel.trim() !== '' && (!props.buttonLink || !resolveLink(props.buttonLink, pages, ''));
  return (
    <>
      <TextField id={fid('title')} label="Title" value={props.title} max={MAX_TITLE} onChange={(title) => set({ title })} />
      <TextField id={fid('subtitle')} label="Subtitle" value={props.subtitle} max={MAX_SUBTITLE} onChange={(subtitle) => set({ subtitle })} />
      <TextField id={fid('button')} label="Button label" value={props.buttonLabel} max={MAX_LABEL} onChange={(buttonLabel) => set({ buttonLabel })} />
      <LinkPicker value={props.buttonLink} pages={pages} onChange={(buttonLink) => set({ buttonLink })} />
      {hiddenButton && (
        <p className="text-xs text-amber-700">The button won&apos;t show until you choose a link.</p>
      )}
      <AddressField id={fid('image')} label="Background image address" value={props.imageUrl ?? ''} onChange={setImageUrl} />
      <StarterImagePicker key={component.id} currentAddress={props.imageUrl ?? ''} onSelect={setImageUrl} />
      <div>
        <Label htmlFor={fid('align')} className={labelClass}>Alignment</Label>
        <Select value={props.align} onValueChange={(value) => set({ align: value === 'left' ? 'left' : 'center' })}>
          <SelectTrigger id={fid('align')} className={fieldClass}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="center">Center</SelectItem>
            <SelectItem value="left">Left</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </>
  );
};
