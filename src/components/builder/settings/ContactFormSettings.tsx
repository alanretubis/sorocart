'use client';

import React from 'react';
import { StoreComponent, StorePage } from '@/types/store';
import { MAX_SUBTITLE, MAX_TITLE } from '@/lib/storeContent';
import { TextField } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'CONTACT_FORM' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

export const ContactFormSettings = ({ component, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  return (
    <>
      <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
      <TextField id={fid('intro')} label="Intro" value={props.intro} max={MAX_SUBTITLE} multiline onChange={(intro) => onChange({ ...component, props: { ...props, intro } })} />
    </>
  );
};
