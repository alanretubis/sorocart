'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUp } from 'lucide-react';
import { BlockLayout, FooterProps, StorePage, StoreTheme } from '@/types/store';
import { resolveLink } from '@/lib/storeContent';
import { BlockShell, EmptyHint } from './BlockShell';

interface FooterBlockProps extends FooterProps {
  layout: BlockLayout;
  theme: StoreTheme;
  pages: StorePage[];
  basePath: string;
  interactive: boolean;
}

const linkClass = 'underline underline-offset-2 break-words rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

const scrollToTop = () => {
  // matchMedia is missing in some environments; smooth scrolling is only skipped when motion is reduced.
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
};

export const FooterBlock = ({ columns, copyright, backToTop, layout, theme, pages, basePath, interactive }: FooterBlockProps) => {
  // Links without a label or a working target are dropped; a column with no link and no heading goes with them.
  const usable = columns.flatMap((column) => {
    const links = column.links.flatMap((link) => {
      const label = link.label.trim();
      const resolved = label ? resolveLink(link.target, pages, basePath) : null;
      return resolved ? [{ id: link.id, label, ...resolved }] : [];
    });
    const heading = column.heading.trim();
    return links.length > 0 || heading ? [{ id: column.id, heading, links }] : [];
  });
  const note = copyright.trim();
  if (usable.length === 0 && !note) return interactive ? null : <EmptyHint layout={layout} theme={theme}>Footer: add columns or a copyright line in the settings</EmptyHint>;

  return (
    <BlockShell layout={layout} theme={theme}>
      {usable.length > 0 && (
        <div className="flex flex-wrap gap-x-12 gap-y-6">
          {usable.map((column) => (
            <div key={column.id} className="min-w-0 max-w-full">
              {column.heading && <h3 className="mb-2 font-bold break-words">{column.heading}</h3>}
              {column.links.length > 0 && (
                <ul className="flex flex-col gap-1 list-none m-0 p-0">
                  {column.links.map((link) => (
                    <li key={link.id}>
                      {!interactive ? (
                        <span className={linkClass}>{link.label}</span>
                      ) : link.external ? (
                        <a href={link.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                          {link.label}
                        </a>
                      ) : (
                        <Link href={link.href} className={linkClass}>
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      {(note || backToTop) && (
        <div className={`${usable.length > 0 ? 'mt-6 border-t pt-4' : ''} flex flex-wrap items-center justify-between gap-3 text-sm`} style={{ borderColor: theme.primaryColor }}>
          {note ? <p className="break-words">{note}</p> : <span />}
          {backToTop &&
            (interactive ? (
              <button type="button" onClick={scrollToTop} className={`inline-flex items-center gap-1 ${linkClass}`}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                Back to top
              </button>
            ) : (
              <span className={`inline-flex items-center gap-1 ${linkClass}`}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                Back to top
              </span>
            ))}
        </div>
      )}
    </BlockShell>
  );
};
