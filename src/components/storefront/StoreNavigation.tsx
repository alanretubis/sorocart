import React from 'react';
import { StoreNavigation as StoreNavigationConfig, StorePage, StoreTheme } from '@/types/store';
import { HOME_PAGE_ID, resolveLink } from '@/lib/storeContent';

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

  return (
    <nav
      aria-label="Store navigation"
      data-style={navigation.style}
      className={
        sidebar
          ? 'w-full md:w-56 md:shrink-0 flex flex-col gap-4 p-6 border-b md:border-b-0 md:border-r'
          : 'w-full flex flex-wrap items-center gap-x-6 gap-y-2 px-8 py-4 border-b'
      }
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor, borderColor: theme.primaryColor, fontFamily: theme.fontFamily }}
    >
      {brand && <span className="min-w-0 break-words text-lg font-bold">{brand}</span>}
      <ul className={`min-w-0 max-w-full ${sidebar ? 'flex flex-col gap-2' : 'flex flex-wrap gap-x-5 gap-y-1'}`}>
        {links.map((l) => (
          <li key={l.id} className="min-w-0">
            <a
              href={l.href}
              aria-current={l.current ? 'page' : undefined}
              {...(l.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="block min-w-0 break-words text-sm border-b-2 border-transparent hover:underline"
              style={l.current ? { borderColor: theme.primaryColor, fontWeight: 600 } : undefined}
            >
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
