import React from 'react';
import { StoreNavigation as StoreNavigationConfig, StorePage, StoreTheme } from '@/types/store';
import { HOME_PAGE_ID, resolveLink } from '@/lib/storeContent';
import { readableTextOn } from '@/lib/blockLayout';
import { fontStack } from '@/lib/themePresets';

interface Props {
  navigation: StoreNavigationConfig | null;
  pages: StorePage[];
  basePath: string;
  // Slug of the page being shown; null means Home.
  activeSlug: string | null;
  theme: StoreTheme;
}

export function StoreNavigation({ navigation, pages, basePath, activeSlug, theme }: Props) {
  if (!navigation) return null;

  // Only links a shopper can use: they have a label and point somewhere that
  // exists and is safe.
  const links = navigation.links.flatMap((link) => {
    const label = link.label.trim();
    const resolved = label ? resolveLink(link.target, pages, basePath) : null;
    if (!resolved) return [];
    const target = link.target;
    const current =
      target.kind === 'page' &&
      (target.pageId === HOME_PAGE_ID
        ? activeSlug === null
        : activeSlug !== null && pages.some((p) => p.id === target.pageId && p.slug === activeSlug));
    return [{ id: link.id, label, ...resolved, current }];
  });
  const brand = navigation.brand.trim();
  if (!brand && links.length === 0) return null;

  const sidebar = navigation.style === 'sidebar';

  const linkList = (
    <ul className={`min-w-0 max-w-full ${sidebar ? 'flex flex-col gap-2' : 'flex flex-wrap gap-x-1 gap-y-0'}`}>
      {links.map((l) => (
        <li key={l.id} className="min-w-0">
          <a
            href={l.href}
            aria-current={l.current ? 'page' : undefined}
            {...(l.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            className={
              sidebar
                ? 'block min-w-0 break-words text-sm border-b-2 border-transparent hover:underline'
                : 'block min-w-0 break-words rounded-sm border border-transparent px-3 py-2 text-sm hover:border-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current'
            }
            style={l.current ? (sidebar ? { borderColor: theme.primaryColor, fontWeight: 600 } : { fontWeight: 700 }) : undefined}
          >
            {l.label}
          </a>
        </li>
      ))}
    </ul>
  );

  // The sidebar keeps the owner's page colours. The navbar is a two-tier header
  // in the owner's primary colour: the brand on top, the links in a slightly
  // darker strip below. Text is whichever of light or dark reads best on it.
  if (sidebar) {
    return (
      <nav
        aria-label="Store navigation"
        data-style={navigation.style}
        className="w-full md:w-56 md:shrink-0 flex flex-col gap-4 p-6 border-b md:border-b-0 md:border-r"
        style={{ backgroundColor: theme.backgroundColor, color: theme.textColor, borderColor: theme.primaryColor, fontFamily: fontStack(theme) }}
      >
        {brand && <span className="min-w-0 break-words text-lg font-bold">{brand}</span>}
        {linkList}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Store navigation"
      data-style={navigation.style}
      className="w-full"
      style={{ backgroundColor: theme.primaryColor, color: readableTextOn(theme.primaryColor), fontFamily: fontStack(theme) }}
    >
      {brand && (
        <div className="px-4 py-3 md:px-6">
          <span className="min-w-0 break-words text-2xl font-bold tracking-tight" style={{ borderBottom: '3px solid currentColor' }}>
            {brand}
          </span>
        </div>
      )}
      {links.length > 0 && (
        <div className="bg-black/20 px-3 py-1 md:px-5">
          {linkList}
        </div>
      )}
    </nav>
  );
}
