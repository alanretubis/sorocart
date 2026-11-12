'use client';

import React from 'react';
import { FeatureIcon, FeatureItem, StoreComponent, StorePage } from '@/types/store';
import { FEATURE_ICONS, MAX_FEATURES, MAX_FEATURE_TEXT, MAX_LABEL } from '@/lib/storeContent';
import { Choice, TextField } from './fields';
import { ItemListEditor } from './ItemListEditor';

interface Props {
  component: Extract<StoreComponent, { type: 'FEATURE_STRIP' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const ICON_LABELS: Record<FeatureIcon, string> = {
  truck: 'Delivery truck',
  'rotate-ccw': 'Returns arrow',
  'shield-check': 'Shield',
  headset: 'Headset',
  gift: 'Gift',
  leaf: 'Leaf',
  star: 'Star',
  tag: 'Price tag',
};

export const FeatureStripSettings = ({ component, onChange }: Props) => {
  const { items } = component.props;
  return (
    <ItemListEditor<FeatureItem>
      label="Features"
      items={items}
      max={MAX_FEATURES}
      addLabel="Add feature"
      createItem={() => ({ id: crypto.randomUUID(), icon: 'star', title: '', text: '' })}
      itemName={(_item, index) => `feature ${index + 1}`}
      onChange={(next) => onChange({ ...component, props: { items: next } })}
      renderItem={(item, update) => (
        <>
          <Choice id={`${item.id}-icon`} label="Icon" value={item.icon} options={FEATURE_ICONS} labels={ICON_LABELS} onChange={(icon) => update({ icon })} />
          <TextField id={`${item.id}-title`} label="Title" value={item.title} max={MAX_LABEL} onChange={(title) => update({ title })} />
          <TextField id={`${item.id}-text`} label="Text" value={item.text} max={MAX_FEATURE_TEXT} multiline onChange={(text) => update({ text })} />
        </>
      )}
    />
  );
};
