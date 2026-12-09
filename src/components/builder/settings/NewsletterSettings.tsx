'use client';

import React from 'react';
import { NewsletterProps, StoreComponent } from '@/types/store';
import { MAX_LABEL, MAX_SUBTITLE, MAX_TITLE } from '@/lib/storeContent';
import { TextField } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'NEWSLETTER' }>;
  onChange: (component: StoreComponent) => void;
}

export const NewsletterSettings = ({ component, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<NewsletterProps>) => onChange({ ...component, props: { ...props, ...patch } });
  return (
    <>
      <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => set({ heading })} />
      <TextField id={fid('intro')} label="Intro" value={props.intro} max={MAX_SUBTITLE} multiline onChange={(intro) => set({ intro })} />
      <TextField id={fid('button-label')} label="Button label" value={props.buttonLabel} max={MAX_LABEL} onChange={(buttonLabel) => set({ buttonLabel })} />
      <TextField id={fid('success-message')} label="Success message" value={props.successMessage} max={MAX_SUBTITLE} onChange={(successMessage) => set({ successMessage })} />
    </>
  );
};
