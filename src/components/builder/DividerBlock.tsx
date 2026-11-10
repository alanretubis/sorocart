import React from 'react';
import { BlockLayout, DividerHeight, DividerProps, StoreTheme } from '@/types/store';
import { backgroundOf, paddingClass } from '@/lib/blockLayout';

interface DividerBlockProps extends DividerProps {
  layout: BlockLayout;
  theme: StoreTheme;
}

const SPACE_CLASSES: Record<DividerHeight, string> = { sm: 'h-4', md: 'h-8', lg: 'h-16' };
const LINE_CLASSES: Record<DividerHeight, string> = { sm: 'my-2', md: 'my-4', lg: 'my-8' };

export const DividerBlock = ({ kind, height, layout, theme }: DividerBlockProps) => {
  const background = backgroundOf(layout);
  return (
    <div className={paddingClass(layout, 'p-0')} style={background ? { backgroundColor: background } : undefined}>
      {kind === 'line' ? (
        // A rule is only decoration, so it is hidden from screen readers.
        <hr aria-hidden="true" className={`border-0 border-t ${LINE_CLASSES[height]}`} style={{ borderColor: theme.primaryColor }} />
      ) : (
        <div aria-hidden="true" className={SPACE_CLASSES[height]} />
      )}
    </div>
  );
};
