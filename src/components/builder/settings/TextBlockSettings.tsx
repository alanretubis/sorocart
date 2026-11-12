'use client';

import React from 'react';
import { StoreComponent, StorePage } from '@/types/store';
import { MAX_CONTENT, MAX_TITLE } from '@/lib/storeContent';
import { TextField } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'TEXT_BLOCK' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const TextBlockSettings = ({ component, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  return (
    <>
      <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
      <TextField id={fid('content')} label="Text" value={props.content} max={MAX_CONTENT} multiline onChange={(content) => onChange({ ...component, props: { ...props, content } })} />
    </>
  );
};
