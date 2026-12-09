'use client';

import React from 'react';
import { DividerHeight, DividerKind, StoreComponent, StorePage } from '@/types/store';
import { DIVIDER_HEIGHTS, DIVIDER_KINDS } from '@/lib/storeContent';
import { Choice } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'DIVIDER' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const KIND_LABELS: Record<DividerKind, string> = { line: 'Line', space: 'Empty space' };
const HEIGHT_LABELS: Record<DividerHeight, string> = { sm: 'Small', md: 'Medium', lg: 'Large' };

export const DividerSettings = ({ component, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  return (
    <>
      <Choice id={fid('kind')} label="Kind" value={props.kind} options={DIVIDER_KINDS} labels={KIND_LABELS} onChange={(kind) => set({ kind })} />
      <Choice id={fid('height')} label="Height" value={props.height} options={DIVIDER_HEIGHTS} labels={HEIGHT_LABELS} onChange={(height) => set({ height })} />
    </>
  );
};
