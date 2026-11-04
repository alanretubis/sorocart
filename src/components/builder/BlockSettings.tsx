'use client';

import React from 'react';
import { StoreComponent, StorePage } from '@/types/store';
import { MAX_CONTENT, MAX_LABEL, MAX_SUBTITLE, MAX_TITLE, resolveLink } from '@/lib/storeContent';
import { LinkPicker } from './LinkPicker';

interface Props {
  component: StoreComponent;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const fieldClass = 'w-full p-2 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg';
const labelClass = 'text-xs font-medium text-slate-500 block mb-1';

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  max: number;
  multiline?: boolean;
  onChange: (value: string) => void;
}

const TextField = ({ id, label, value, max, multiline, onChange }: TextFieldProps) => (
  <div>
    <label htmlFor={id} className={labelClass}>{label}</label>
    {multiline ? (
      <textarea id={id} value={value} maxLength={max} rows={5} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
    ) : (
      <input id={id} type="text" value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
    )}
  </div>
);

export const BlockSettings = ({ component, pages, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;

  // Every field builds its change from the props it was rendered with and calls
  // onChange in the same event, so a keystroke reaches the draft synchronously.
  let fields: React.ReactNode = null;
  switch (component.type) {
    case 'HERO': {
      const { props } = component;
      const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
      const hiddenButton = props.buttonLabel.trim() !== '' && (!props.buttonLink || !resolveLink(props.buttonLink, pages, ''));
      fields = (
        <>
          <TextField id={fid('title')} label="Title" value={props.title} max={MAX_TITLE} onChange={(title) => set({ title })} />
          <TextField id={fid('subtitle')} label="Subtitle" value={props.subtitle} max={MAX_SUBTITLE} onChange={(subtitle) => set({ subtitle })} />
          <TextField id={fid('button')} label="Button label" value={props.buttonLabel} max={MAX_LABEL} onChange={(buttonLabel) => set({ buttonLabel })} />
          <LinkPicker value={props.buttonLink} pages={pages} onChange={(buttonLink) => set({ buttonLink })} />
          {hiddenButton && (
            <p className="text-xs text-amber-700">The button won&apos;t show until you choose a link.</p>
          )}
          <div>
            <label htmlFor={fid('align')} className={labelClass}>Alignment</label>
            <select
              id={fid('align')}
              value={props.align}
              onChange={(e) => set({ align: e.target.value === 'left' ? 'left' : 'center' })}
              className={fieldClass}
            >
              <option value="center">Center</option>
              <option value="left">Left</option>
            </select>
          </div>
        </>
      );
      break;
    }
    case 'TEXT_BLOCK': {
      const { props } = component;
      fields = (
        <>
          <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
          <TextField id={fid('content')} label="Text" value={props.content} max={MAX_CONTENT} multiline onChange={(content) => onChange({ ...component, props: { ...props, content } })} />
        </>
      );
      break;
    }
    case 'PRODUCT_GRID': {
      const { props } = component;
      fields = (
        <>
          <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
          <div className="flex items-center gap-2">
            <input
              id={fid('search')}
              type="checkbox"
              checked={props.showSearch}
              onChange={(e) => onChange({ ...component, props: { ...props, showSearch: e.target.checked } })}
            />
            <label htmlFor={fid('search')} className="text-sm text-slate-700">Show search box</label>
          </div>
        </>
      );
      break;
    }
    case 'CONTACT_FORM': {
      const { props } = component;
      fields = (
        <>
          <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
          <TextField id={fid('intro')} label="Intro" value={props.intro} max={MAX_SUBTITLE} multiline onChange={(intro) => onChange({ ...component, props: { ...props, intro } })} />
        </>
      );
      break;
    }
  }

  // Keys typed here (Space, Enter) must never reach a drag sensor; the drag
  // listeners live on the handle only, and this stop is a second guard.
  return (
    <div
      className="mt-2 p-4 bg-white text-slate-800 rounded-lg border border-slate-200 shadow-sm flex flex-col gap-3"
      onKeyDown={(e) => e.stopPropagation()}
    >
      {fields}
    </div>
  );
};
