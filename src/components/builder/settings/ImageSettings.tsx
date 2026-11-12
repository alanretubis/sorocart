'use client';

import React from 'react';
import { StarterImagePicker } from '../StarterImagePicker';
import { StoreComponent, StorePage } from '@/types/store';
import { IMAGE_ASPECTS, MAX_ALT, MAX_CAPTION } from '@/lib/storeContent';
import { AddressField, ASPECT_LABELS, Choice, TextField } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'IMAGE' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const ImageSettings = ({ component, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  return (
    <>
      <AddressField id={fid('image')} label="Image address" value={props.imageUrl} onChange={(value) => set({ imageUrl: value.trim() === '' ? '' : value })} />
      <StarterImagePicker key={component.id} currentAddress={props.imageUrl} onSelect={(imageUrl) => set({ imageUrl })} />
      <TextField
        id={fid('alt')}
        label="Alt text"
        value={props.alt}
        max={MAX_ALT}
        hint={props.imageUrl.trim() !== '' && props.alt.trim() === '' ? "Describe the image for people who can't see it. Leave it empty only if the image is purely decorative." : undefined}
        onChange={(alt) => set({ alt })}
      />
      <TextField id={fid('caption')} label="Caption" value={props.caption} max={MAX_CAPTION} onChange={(caption) => set({ caption })} />
      <Choice id={fid('aspect')} label="Aspect ratio" value={props.aspect} options={IMAGE_ASPECTS} labels={ASPECT_LABELS} onChange={(aspect) => set({ aspect })} />
    </>
  );
};
