import React from 'react';
import { BlockLayout, StoreTheme, TestimonialsProps } from '@/types/store';
import { BlockShell, EmptyHint } from './BlockShell';

interface TestimonialsBlockProps extends TestimonialsProps {
  layout: BlockLayout;
  theme: StoreTheme;
  interactive: boolean;
}

export const TestimonialsBlock = ({ heading, items, layout, theme, interactive }: TestimonialsBlockProps) => {
  const usable = items.filter((i) => i.quote.trim() !== '');
  if (usable.length === 0) return interactive ? null : <EmptyHint layout={layout} theme={theme}>Testimonials: add quotes in the settings</EmptyHint>;
  return (
    <BlockShell layout={layout} theme={theme} heading={heading.trim() || undefined}>
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-6 list-none m-0 p-0">
        {usable.map((item) => {
          const by = [item.name.trim(), item.place.trim()].filter(Boolean).join(', ');
          return (
            <li key={item.id} className="min-w-0">
              <blockquote className="m-0 border-l-4 pl-4" style={{ borderColor: theme.primaryColor }}>
                <p className="whitespace-pre-wrap break-words">{item.quote}</p>
                {by && <footer className="mt-2 text-sm font-semibold break-words">{by}</footer>}
              </blockquote>
            </li>
          );
        })}
      </ul>
    </BlockShell>
  );
};
