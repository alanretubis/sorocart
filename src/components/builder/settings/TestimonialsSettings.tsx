'use client';

import React from 'react';
import { StoreComponent, StorePage, TestimonialItem } from '@/types/store';
import { MAX_LABEL, MAX_QUOTE, MAX_TESTIMONIALS, MAX_TITLE } from '@/lib/storeContent';
import { TextField } from './fields';
import { ItemListEditor } from './ItemListEditor';

interface Props {
  component: Extract<StoreComponent, { type: 'TESTIMONIALS' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const TestimonialsSettings = ({ component, onChange }: Props) => {
  const { props } = component;
  return (
    <>
      <TextField id={`${component.id}-heading`} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
      <ItemListEditor<TestimonialItem>
        label="Testimonials"
        items={props.items}
        max={MAX_TESTIMONIALS}
        addLabel="Add testimonial"
        createItem={() => ({ id: crypto.randomUUID(), quote: '', name: '', place: '' })}
        itemName={(_item, index) => `testimonial ${index + 1}`}
        onChange={(items) => onChange({ ...component, props: { ...props, items } })}
        renderItem={(item, update) => (
          <>
            <TextField id={`${item.id}-quote`} label="Quote" value={item.quote} max={MAX_QUOTE} multiline onChange={(quote) => update({ quote })} />
            <TextField id={`${item.id}-name`} label="Name" value={item.name} max={MAX_LABEL} onChange={(name) => update({ name })} />
            <TextField id={`${item.id}-place`} label="Place" value={item.place} max={MAX_LABEL} onChange={(place) => update({ place })} />
          </>
        )}
      />
    </>
  );
};
