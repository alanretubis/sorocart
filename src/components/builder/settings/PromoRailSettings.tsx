'use client';

import React from 'react';
import { PromoCard, StoreComponent, StorePage } from '@/types/store';
import { MAX_PROMO_CARDS, MAX_SUBTITLE, MAX_TITLE } from '@/lib/storeContent';
import { LinkPicker } from '../LinkPicker';
import { AddressField, ColorField, TextField } from './fields';
import { ItemListEditor } from './ItemListEditor';

interface Props {
  component: Extract<StoreComponent, { type: 'PROMO_RAIL' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const PromoRailSettings = ({ component, pages, onChange }: Props) => {
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  return (
    <>
      <TextField id={`${component.id}-heading`} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => set({ heading })} />
      <ItemListEditor<PromoCard>
        label="Cards"
        items={props.cards}
        max={MAX_PROMO_CARDS}
        addLabel="Add card"
        createItem={() => ({ id: crypto.randomUUID(), heading: '', subline: '', imageUrl: '', finePrint: '', background: null, link: null })}
        itemName={(_card, index) => `card ${index + 1}`}
        onChange={(cards) => set({ cards })}
        renderItem={(card, update) => (
          <>
            <TextField id={`${card.id}-heading`} label="Card heading" value={card.heading} max={MAX_TITLE} onChange={(heading) => update({ heading })} />
            <TextField id={`${card.id}-subline`} label="Subline" value={card.subline} max={MAX_SUBTITLE} onChange={(subline) => update({ subline })} />
            <AddressField id={`${card.id}-image`} label="Image address" value={card.imageUrl} onChange={(imageUrl) => update({ imageUrl })} />
            <TextField id={`${card.id}-fine-print`} label="Fine print" value={card.finePrint} max={MAX_SUBTITLE} onChange={(finePrint) => update({ finePrint })} />
            <ColorField id={`${card.id}-background`} label="Card background colour" value={card.background} onChange={(background) => update({ background })} />
            <LinkPicker value={card.link} pages={pages} onChange={(link) => update({ link })} />
          </>
        )}
      />
    </>
  );
};
