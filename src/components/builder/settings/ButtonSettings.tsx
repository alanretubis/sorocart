'use client';

import React from 'react';
import { ButtonAlign, ButtonSize, ButtonStyle, StoreComponent, StorePage } from '@/types/store';
import { BUTTON_ALIGNS, BUTTON_SIZES, BUTTON_STYLES, MAX_LABEL, resolveLink } from '@/lib/storeContent';
import { LinkPicker } from '../LinkPicker';
import { Choice, TextField } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'BUTTON' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const STYLE_LABELS: Record<ButtonStyle, string> = { solid: 'Solid', outline: 'Outline' };
const SIZE_LABELS: Record<ButtonSize, string> = { sm: 'Small', md: 'Medium', lg: 'Large' };
const ALIGN_LABELS: Record<ButtonAlign, string> = { left: 'Left', center: 'Center', right: 'Right' };

export const ButtonSettings = ({ component, pages, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  const hidden = props.label.trim() === '' || !props.link || !resolveLink(props.link, pages, '');
  return (
    <>
      <TextField id={fid('label')} label="Button label" value={props.label} max={MAX_LABEL} onChange={(label) => set({ label })} />
      <LinkPicker value={props.link} pages={pages} onChange={(link) => set({ link })} />
      {hidden && <p className="text-xs text-amber-700">The button won&apos;t show until it has a label and a link.</p>}
      <Choice id={fid('style')} label="Style" value={props.style} options={BUTTON_STYLES} labels={STYLE_LABELS} onChange={(style) => set({ style })} />
      <Choice id={fid('size')} label="Size" value={props.size} options={BUTTON_SIZES} labels={SIZE_LABELS} onChange={(size) => set({ size })} />
      <Choice id={fid('align')} label="Alignment" value={props.align} options={BUTTON_ALIGNS} labels={ALIGN_LABELS} onChange={(align) => set({ align })} />
    </>
  );
};
