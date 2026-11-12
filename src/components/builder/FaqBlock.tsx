import React from 'react';
import { BlockLayout, FaqProps, StoreTheme } from '@/types/store';
import { BlockShell, EmptyHint } from './BlockShell';

interface FaqBlockProps extends FaqProps {
  layout: BlockLayout;
  theme: StoreTheme;
  interactive: boolean;
}

// Native details and summary: they open without JavaScript, by keyboard, and report their state to screen readers.
export const FaqBlock = ({ heading, items, layout, theme, interactive }: FaqBlockProps) => {
  const usable = items.filter((i) => i.question.trim() !== '');
  if (usable.length === 0) return interactive ? null : <EmptyHint layout={layout} theme={theme}>FAQ: add questions in the settings</EmptyHint>;
  return (
    <BlockShell layout={layout} theme={theme} heading={heading.trim() || undefined}>
      <div className="flex flex-col divide-y" style={{ borderColor: theme.primaryColor }}>
        {usable.map((item) => (
          <details key={item.id} className="group py-3" style={{ borderColor: theme.primaryColor }}>
            <summary className="cursor-pointer font-semibold break-words rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              {item.question}
            </summary>
            <p className="mt-2 whitespace-pre-wrap break-words">{item.answer}</p>
          </details>
        ))}
      </div>
    </BlockShell>
  );
};
