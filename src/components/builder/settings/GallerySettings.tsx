'use client';

import React from 'react';
import { GalleryColumns, GalleryImage, StoreComponent, StorePage } from '@/types/store';
import { GALLERY_COLUMNS, MAX_ALT, MAX_GALLERY, MAX_TITLE } from '@/lib/storeContent';
import { AddressField, Choice, TextField } from './fields';
import { ItemListEditor } from './ItemListEditor';

interface Props {
  component: Extract<StoreComponent, { type: 'GALLERY' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const COLUMN_LABELS: Record<GalleryColumns, string> = { 2: '2 columns', 3: '3 columns', 4: '4 columns' };

export const GallerySettings = ({ component, onChange }: Props) => {
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  return (
    <>
      <TextField id={`${component.id}-heading`} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => set({ heading })} />
      <Choice id={`${component.id}-columns`} label="Columns" value={props.columns} options={GALLERY_COLUMNS} labels={COLUMN_LABELS} onChange={(columns) => set({ columns })} />
      <ItemListEditor<GalleryImage>
        label="Images"
        items={props.images}
        max={MAX_GALLERY}
        addLabel="Add image"
        createItem={() => ({ id: crypto.randomUUID(), imageUrl: '', alt: '' })}
        itemName={(_item, index) => `image ${index + 1}`}
        onChange={(images) => set({ images })}
        renderItem={(item, update) => (
          <>
            <AddressField id={`${item.id}-url`} label="Image address" value={item.imageUrl} onChange={(imageUrl) => update({ imageUrl })} />
            <TextField id={`${item.id}-alt`} label="Alt text" value={item.alt} max={MAX_ALT} onChange={(alt) => update({ alt })} />
          </>
        )}
      />
    </>
  );
};
