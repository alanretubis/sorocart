'use client';

import React from 'react';
import { FaqItem, StoreComponent, StorePage } from '@/types/store';
import { MAX_ANSWER, MAX_FAQ, MAX_TITLE } from '@/lib/storeContent';
import { TextField } from './fields';
import { ItemListEditor } from './ItemListEditor';

interface Props {
  component: Extract<StoreComponent, { type: 'FAQ' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const FaqSettings = ({ component, onChange }: Props) => {
  const { props } = component;
  return (
    <>
      <TextField id={`${component.id}-heading`} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
      <ItemListEditor<FaqItem>
        label="Questions"
        items={props.items}
        max={MAX_FAQ}
        addLabel="Add question"
        createItem={() => ({ id: crypto.randomUUID(), question: '', answer: '' })}
        itemName={(_item, index) => `question ${index + 1}`}
        onChange={(items) => onChange({ ...component, props: { ...props, items } })}
        renderItem={(item, update) => (
          <>
            <TextField id={`${item.id}-question`} label="Question" value={item.question} max={MAX_TITLE} onChange={(question) => update({ question })} />
            <TextField id={`${item.id}-answer`} label="Answer" value={item.answer} max={MAX_ANSWER} multiline onChange={(answer) => update({ answer })} />
          </>
        )}
      />
    </>
  );
};
