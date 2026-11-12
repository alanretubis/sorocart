'use client';

import React, { useEffect, useRef, useState } from 'react';
import { BlockLayout, StoreComponent } from '@/types/store';
import { CORNERS, DEFAULT_LAYOUT, HEX_COLOR, MIN_HEIGHTS, PADDINGS, SPANS, isDefaultLayout, layoutOf, withLayout } from '@/lib/blockLayout';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Choice, CORNER_LABELS, MIN_HEIGHT_LABELS, PADDING_LABELS, SPAN_LABELS, fieldClass, labelClass } from './fields';

export const LayoutSettings = ({ component, onChange }: { component: StoreComponent; onChange: (component: StoreComponent) => void }) => {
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
