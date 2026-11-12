'use client';

import React, { useEffect, useRef, useState } from 'react';
import { BlockLayout, BlockSpan, ImageAspect, StoreComponent, StorePage } from '@/types/store';
import { CORNERS, DEFAULT_LAYOUT, HEX_COLOR, MIN_HEIGHTS, PADDINGS, SPANS, isDefaultLayout, layoutOf, withLayout } from '@/lib/blockLayout';
import { GRID_COLUMNS, IMAGE_ASPECTS, MAX_ALT, MAX_CAPTION, MAX_CONTENT, MAX_LABEL, MAX_SUBTITLE, MAX_TITLE, MAX_URL, resolveLink, safeImageSrc } from '@/lib/storeContent';
import { LinkPicker } from './LinkPicker';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Props {
  component: StoreComponent;
  pages: StorePage[];
  onChange: (component: StoreComponent) => void;
}

const fieldClass = 'bg-slate-50 text-slate-800';
const labelClass = 'text-xs font-medium text-slate-500 block mb-1';

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  max: number;
  multiline?: boolean;
  // Helper text under the field, read out with it.
  hint?: string;
  onChange: (value: string) => void;
}

const TextField = ({ id, label, value, max, multiline, hint, onChange }: TextFieldProps) => {
  const describedBy = hint ? `${id}-hint` : undefined;
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>{label}</Label>
      {multiline ? (
        <Textarea id={id} value={value} maxLength={max} rows={5} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
      ) : (
        <Input id={id} type="text" value={value} maxLength={max} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
      )}
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-amber-700">{hint}</p>}
    </div>
  );
};

const ASPECT_LABELS: Record<ImageAspect, string> = { auto: 'Auto', '1:1': 'Square (1:1)', '4:3': 'Landscape (4:3)', '16:9': 'Wide (16:9)' };

// The address is saved as typed (the server refuses a bad one). The field is marked invalid
// at once, but the message waits until the owner leaves the field, so a half-typed address
// is not announced as an error.
const AddressField = ({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) => {
  const [left, setLeft] = useState(false);
  const invalid = value.trim() !== '' && !safeImageSrc(value.trim());
  const showMessage = invalid && left;
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>{label}</Label>
      <Input
        id={id}
        type="text"
        value={value}
        maxLength={MAX_URL}
        placeholder="https://"
        aria-invalid={invalid}
        aria-describedby={showMessage ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setLeft(true)}
        className={fieldClass}
      />
      {showMessage && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-600">
          Use an address that starts with https://
        </p>
      )}
    </div>
  );
};

const SPAN_LABELS: Record<BlockSpan, string> = {
  3: 'Quarter (3 of 12)',
  4: 'Third (4 of 12)',
  6: 'Half (6 of 12)',
  8: 'Two thirds (8 of 12)',
  9: 'Three quarters (9 of 12)',
  12: 'Full width (12 of 12)',
};
const MIN_HEIGHT_LABELS: Record<BlockLayout['minHeight'], string> = { auto: 'Auto', sm: 'Small', md: 'Medium', lg: 'Large' };
const PADDING_LABELS: Record<BlockLayout['padding'], string> = { default: 'Block default', none: 'None', compact: 'Compact', spacious: 'Spacious' };
const CORNER_LABELS: Record<BlockLayout['corners'], string> = { default: 'Block default', square: 'Square', rounded: 'Rounded' };

interface ChoiceProps<T extends string | number> {
  id: string;
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}

function Choice<T extends string | number>({ id, label, value, options, labels, onChange }: ChoiceProps<T>) {
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>{label}</Label>
      <Select
        value={String(value)}
        onValueChange={(v) => {
          const next = options.find((o) => String(o) === v);
          if (next !== undefined) onChange(next);
        }}
      >
        <SelectTrigger id={id} className={fieldClass}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={String(o)} value={String(o)}>{labels[o]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const LayoutSettings = ({ component, onChange }: { component: StoreComponent; onChange: (component: StoreComponent) => void }) => {
  const fid = (name: string) => `${component.id}-layout-${name}`;
  const layout = layoutOf(component);
  const [text, setText] = useState(layout.background ?? '');
  // The last background this panel reported, to tell an outside change from its own echo.
  const emitted = useRef<string | null>(layout.background);
  useEffect(() => {
    if (layout.background === emitted.current) return;
    emitted.current = layout.background;
    setText(layout.background ?? '');
  }, [layout.background]);

  const emit = (next: BlockLayout) => {
    emitted.current = next.background;
    onChange(withLayout(component, next));
  };
  const set = (patch: Partial<BlockLayout>) => emit({ ...layout, ...patch });
  const trimmed = text.trim();
  const invalid = trimmed !== '' && !HEX_COLOR.test(trimmed);
  const isDefault = isDefaultLayout(layout);

  return (
    <div className="flex flex-col gap-3">
      <Choice id={fid('span')} label="Width" value={layout.span} options={SPANS} labels={SPAN_LABELS} onChange={(span) => set({ span })} />
      <Choice id={fid('height')} label="Minimum height" value={layout.minHeight} options={MIN_HEIGHTS} labels={MIN_HEIGHT_LABELS} onChange={(minHeight) => set({ minHeight })} />
      <Choice id={fid('padding')} label="Padding" value={layout.padding} options={PADDINGS} labels={PADDING_LABELS} onChange={(padding) => set({ padding })} />
      <Choice id={fid('corners')} label="Corners" value={layout.corners} options={CORNERS} labels={CORNER_LABELS} onChange={(corners) => set({ corners })} />
      <div>
        <Label htmlFor={fid('background')} className={labelClass}>Background colour</Label>
        <div className="flex items-center gap-2">
          <Input
            id={fid('background')}
            type="text"
            value={text}
            maxLength={7}
            placeholder="#rrggbb"
            aria-invalid={invalid}
            aria-describedby={invalid ? fid('background-error') : undefined}
            className={fieldClass}
            onChange={(e) => {
              const v = e.target.value;
              setText(v);
              if (v.trim() === '') set({ background: null });
              else if (HEX_COLOR.test(v.trim())) set({ background: v.trim() });
            }}
          />
          <input
            type="color"
            aria-label="Background colour picker"
            className="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-slate-50 p-1"
            value={layout.background && HEX_COLOR.test(layout.background) ? layout.background.toLowerCase() : '#ffffff'}
            onChange={(e) => {
              setText(e.target.value);
              set({ background: e.target.value });
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Clear background colour"
            disabled={text === ''}
            onClick={() => {
              setText('');
              set({ background: null });
            }}
          >
            Clear
          </Button>
        </div>
        {invalid && (
          <p id={fid('background-error')} role="alert" className="mt-1 text-xs text-red-600">
            Enter a colour like #1a2b3c.
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isDefault && !invalid}
        onClick={() => {
          setText('');
          emit(DEFAULT_LAYOUT);
        }}
      >
        Reset layout
      </Button>
    </div>
  );
};

export const BlockSettings = ({ component, pages, onChange }: Props) => {
  const fid = (name: string) => `${component.id}-${name}`;

  // Every field builds its change from the props it was rendered with and calls
  // onChange in the same event, so a keystroke reaches the draft synchronously.
  let fields: React.ReactNode = null;
  switch (component.type) {
    case 'HERO': {
      const { props } = component;
      const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
      // An empty (or blank) address stores no key at all.
      const setImageUrl = (value: string) => {
        const next = { ...props };
        if (value.trim() === '') delete next.imageUrl;
        else next.imageUrl = value;
        onChange({ ...component, props: next });
      };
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
          <AddressField id={fid('image')} label="Background image address" value={props.imageUrl ?? ''} onChange={setImageUrl} />
          <div>
            <Label htmlFor={fid('align')} className={labelClass}>Alignment</Label>
            <Select value={props.align} onValueChange={(value) => set({ align: value === 'left' ? 'left' : 'center' })}>
              <SelectTrigger id={fid('align')} className={fieldClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="center">Center</SelectItem>
                <SelectItem value="left">Left</SelectItem>
              </SelectContent>
            </Select>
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
      // Default stores no key at all, so the grid keeps its original columns.
      const setColumns = (value: string) => {
        const columns = GRID_COLUMNS.find((c) => String(c) === value);
        const next = { ...props };
        if (columns === undefined) delete next.columns;
        else next.columns = columns;
        onChange({ ...component, props: next });
      };
      fields = (
        <>
          <TextField id={fid('heading')} label="Heading" value={props.heading} max={MAX_TITLE} onChange={(heading) => onChange({ ...component, props: { ...props, heading } })} />
          <div className="flex items-center gap-2">
            <Switch
              id={fid('search')}
              checked={props.showSearch}
              onCheckedChange={(showSearch) => onChange({ ...component, props: { ...props, showSearch } })}
            />
            <Label htmlFor={fid('search')} className="text-sm text-slate-700">Show search box</Label>
          </div>
          <div>
            <Label htmlFor={fid('columns')} className={labelClass}>Columns</Label>
            <Select value={props.columns === undefined ? 'default' : String(props.columns)} onValueChange={setColumns}>
              <SelectTrigger id={fid('columns')} className={fieldClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Default</SelectItem>
                {GRID_COLUMNS.map((c) => (
                  <SelectItem key={c} value={String(c)}>{`${c} columns`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      );
      break;
    }
    case 'IMAGE': {
      const { props } = component;
      const set = (patch: Partial<typeof props>) => onChange({ ...component, props: { ...props, ...patch } });
      fields = (
        <>
          <AddressField id={fid('image')} label="Image address" value={props.imageUrl} onChange={(value) => set({ imageUrl: value.trim() === '' ? '' : value })} />
          <TextField
            id={fid('alt')}
            label="Alt text"
            value={props.alt}
            max={MAX_ALT}
            hint={props.imageUrl.trim() !== '' && props.alt.trim() === '' ? "Describe the image for people who can't see it. Leave it empty only if the image is purely decorative." : undefined}
            onChange={(alt) => set({ alt })}
          />
          <TextField id={fid('caption')} label="Caption" value={props.caption} max={MAX_CAPTION} onChange={(caption) => set({ caption })} />
          <Choice id={fid('aspect')} label="Aspect ratio" value={props.aspect} options={IMAGE_ASPECTS} labels={ASPECT_LABELS} onChange={(aspect) => set({ aspect })} />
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

  const [tab, setTab] = useState('content');

  // Keys typed here (Space, Enter) must never reach a drag sensor; the drag
  // listeners live on the handle only, and this stop is a second guard.
  return (
    <div
      className="mt-2 p-4 bg-white text-slate-800 rounded-lg border border-slate-200 shadow-sm flex flex-col gap-3"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full">
          <TabsTrigger value="content" className="flex-1">Content</TabsTrigger>
          <TabsTrigger value="layout" className="flex-1">Layout</TabsTrigger>
        </TabsList>
        {/* Both panels stay mounted so switching tabs never remounts the fields. */}
        <TabsContent value="content" forceMount hidden={tab !== 'content'}>
          <div className="flex flex-col gap-3">{fields}</div>
        </TabsContent>
        <TabsContent value="layout" forceMount hidden={tab !== 'layout'}>
          <LayoutSettings component={component} onChange={onChange} />
        </TabsContent>
      </Tabs>
    </div>
  );
};
