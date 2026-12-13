import React from 'react';
import { StoreNavigation as StoreNavigationConfig, StorePage, StoreTheme } from '@/types/store';
import { HOME_PAGE_ID, LISTING_SLUG, MAX_QUERY, resolveLink } from '@/lib/storeContent';
import { readableTextOn } from '@/lib/blockLayout';
import { fontStack, storeBrand } from '@/lib/themePresets';
import { listingHref } from '@/lib/productListing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Props {
  navigation: StoreNavigationConfig | null;
  pages: StorePage[];
  basePath: string;
  // Slug of the page being shown; null means Home.
  activeSlug: string | null;
  theme: StoreTheme;
  // Shown at the end of the top bar (the shopper's account, orders and cart). The sidebar has no top bar, so it
  // ignores them; the page shows them in its content instead.
  actions?: React.ReactNode;
  offline?: boolean;
  departments?: { key: string; label: string }[];
  listingCategory?: string;
}

export function StoreNavigation({ navigation, pages, basePath, activeSlug, theme, actions, offline = false, departments = [], listingCategory }: Props) {
  const brand = storeBrand(theme, navigation);
  if (!navigation) {
    return brand ? (
      <header className="px-4 py-3 md:px-6" style={{ fontFamily: fontStack(theme) }}>
        <p className="break-words text-2xl font-bold tracking-tight">{brand}</p>
      </header>
    ) : null;
  }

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
  const header = navigation.style === 'header' && !offline;
  // The header always shows its search, so it is never empty.
  const sidebar = navigation.style === 'sidebar';
  const topActions = sidebar ? null : actions;
  if (!header && !brand && links.length === 0 && !topActions) return null;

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
      {(brand || header || topActions) && (
        <div className={`px-4 py-3 md:px-6 ${header || topActions ? 'flex flex-wrap items-center justify-between gap-3' : ''}`}>
          {brand && (
            <span className="order-1 min-w-0 break-words text-2xl font-bold tracking-tight" style={{ borderBottom: '3px solid currentColor' }}>
              {brand}
            </span>
          )}
          {header && (
            // A plain GET form: works without client JavaScript.
            <form role="search" action={`${basePath}/${LISTING_SLUG}`} method="get" className="order-3 flex w-full min-w-0 gap-2 sm:order-2 sm:w-auto sm:min-w-[16rem] sm:flex-1 sm:max-w-md">
              <label htmlFor="store-search-q" className="sr-only">Search products</label>
              <Input
                id="store-search-q"
                type="search"
                name="q"
                maxLength={MAX_QUERY}
                placeholder="Search products"
                className="h-12 min-w-0 flex-1 bg-white text-slate-900 placeholder:text-slate-600 md:h-9"
              />
              <Button type="submit" className="h-12 bg-[#ffd814] text-slate-900 hover:bg-[#f7ca00] md:h-9">
                Search
              </Button>
            </form>
          )}
          {topActions && <div className="order-2 ml-auto flex shrink-0 justify-end sm:order-3">{topActions}</div>}
        </div>
      )}
      {header && departments.length > 0 && !pages.some((p) => p.slug === LISTING_SLUG) && (
        <ul aria-label="Shop by category" className="flex flex-wrap gap-x-4 gap-y-2 border-t border-current/30 px-4 py-2 text-sm md:px-6">
          <li>
            <a href={listingHref(basePath)} aria-current={activeSlug === LISTING_SLUG && !listingCategory ? 'page' : undefined}
              className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">All products</a>
          </li>
          {departments.map(({ key, label }) => (
            <li key={key} className="min-w-0 max-w-full break-words">
              <a href={listingHref(basePath, { category: key })}
                aria-current={activeSlug === LISTING_SLUG && listingCategory === key ? 'page' : undefined}
                className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">{label}</a>
            </li>
          ))}
        </ul>
      )}
      {links.length > 0 && (
        <div className="border-t border-current/30 px-3 py-1 md:px-5">
          {linkList}
        </div>
      )}
    </nav>
  );
}
