'use client';

import React, { useState } from 'react';
import { BlockLayout, StoreComponent } from '@/types/store';
import { CORNERS, DEFAULT_LAYOUT, MIN_HEIGHTS, PADDINGS, SPANS, isDefaultLayout, layoutOf, withLayout } from '@/lib/blockLayout';
import { Button } from '@/components/ui/button';
import { Choice, ColorField, CORNER_LABELS, MIN_HEIGHT_LABELS, PADDING_LABELS, SPAN_LABELS } from './fields';

export const LayoutSettings = ({ component, onChange }: { component: StoreComponent; onChange: (component: StoreComponent) => void }) => {
  const fid = (name: string) => `${component.id}-layout-${name}`;
  const layout = layoutOf(component);
  // Bumped by Reset layout so the colour field drops any half-typed text.
  const [resetCount, setResetCount] = useState(0);
  const [invalid, setInvalid] = useState(false);

  const emit = (next: BlockLayout) => {
    onChange(withLayout(component, next));
  };
  const set = (patch: Partial<BlockLayout>) => emit({ ...layout, ...patch });
  const isDefault = isDefaultLayout(layout);

  return (
    <div className="flex flex-col gap-3">
      <Choice id={fid('span')} label="Width" value={layout.span} options={SPANS} labels={SPAN_LABELS} onChange={(span) => set({ span })} />
      <Choice id={fid('height')} label="Minimum height" value={layout.minHeight} options={MIN_HEIGHTS} labels={MIN_HEIGHT_LABELS} onChange={(minHeight) => set({ minHeight })} />
      <Choice id={fid('padding')} label="Padding" value={layout.padding} options={PADDINGS} labels={PADDING_LABELS} onChange={(padding) => set({ padding })} />
      <Choice id={fid('corners')} label="Corners" value={layout.corners} options={CORNERS} labels={CORNER_LABELS} onChange={(corners) => set({ corners })} />
      <ColorField
        key={resetCount}
        id={fid('background')}
        label="Background colour"
        value={layout.background}
        onChange={(background) => set({ background })}
        onInvalidChange={setInvalid}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isDefault && !invalid}
        onClick={() => {
          setResetCount((n) => n + 1);
          emit(DEFAULT_LAYOUT);
        }}
      >
        Reset layout
      </Button>
    </div>
  );
};
