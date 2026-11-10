import React from 'react';
import { BlockLayout, StoreTheme } from '@/types/store';
import { backgroundOf, cornersClass, paddingClass, readableTextOn } from '@/lib/blockLayout';

interface Props {
  layout: BlockLayout;
  theme: StoreTheme;
  heading?: string;
  children: React.ReactNode;
}

// The frame the list blocks share: the theme's colours (or a readable text colour on a coloured block),
// the block's padding and corners, and an optional heading.
export const BlockShell = ({ layout, theme, heading, children }: Props) => {
  const background = backgroundOf(layout);
  return (
    <div
      className={`${paddingClass(layout, 'p-6')} border text-left ${cornersClass(layout, 'rounded-md')} my-2 shadow-sm`}
      style={{
        backgroundColor: background ?? theme.backgroundColor,
        color: background ? readableTextOn(background) : theme.textColor,
        borderColor: theme.primaryColor,
      }}
    >
      {heading && <h2 className="text-xl font-bold mb-4 break-words">{heading}</h2>}
      {children}
    </div>
  );
};

// On the canvas an empty block shows this, so it can still be selected.
export const EmptyHint = ({ layout, theme, children }: { layout: BlockLayout; theme: StoreTheme; children: React.ReactNode }) => (
  <BlockShell layout={layout} theme={theme}>
    <p className="italic break-words">{children}</p>
  </BlockShell>
);
