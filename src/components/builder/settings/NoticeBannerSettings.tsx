'use client';

import React from 'react';
import { NoticeTone, StoreComponent, StorePage } from '@/types/store';
import { MAX_LABEL, MAX_SUBTITLE, NOTICE_TONES, resolveLink } from '@/lib/storeContent';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { LinkPicker } from '../LinkPicker';
import { Choice, TextField } from './fields';

interface Props {
  component: Extract<StoreComponent, { type: 'NOTICE_BANNER' }>;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const TONE_LABELS: Record<NoticeTone, string> = { info: 'Info', promo: 'Promo', alert: 'Alert' };

export const NoticeBannerSettings = ({ component, pages, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;
  const { props } = component;
  const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
  const linkHidden = props.link !== null && (props.linkLabel.trim() === '' || !resolveLink(props.link, pages, ''));
  return (
    <>
      <TextField id={fid('text')} label="Text" value={props.text} max={MAX_SUBTITLE} multiline onChange={(text) => set({ text })} />
      <LinkPicker value={props.link} pages={pages} onChange={(link) => set({ link })} />
      <TextField id={fid('linkLabel')} label="Link label" value={props.linkLabel} max={MAX_LABEL} onChange={(linkLabel) => set({ linkLabel })} />
      {linkHidden && <p className="text-xs text-amber-700">The link won&apos;t show until it has a label and a working target.</p>}
      <Choice id={fid('tone')} label="Tone" value={props.tone} options={NOTICE_TONES} labels={TONE_LABELS} onChange={(tone) => set({ tone })} />
      <div className="flex items-center gap-2">
        <Switch id={fid('dismissible')} checked={props.dismissible} onCheckedChange={(dismissible) => set({ dismissible })} />
        <Label htmlFor={fid('dismissible')} className="text-sm text-slate-700">Let shoppers dismiss it</Label>
      </div>
    </>
  );
};
