'use client';

import React from 'react';
import { StoreComponent, StoreNavigation as StoreNavigationConfig, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { FooterBlock } from '@/components/builder/FooterBlock';
import { DEFAULT_LAYOUT, readableTextOn } from '@/lib/blockLayout';
import { normalizeSharedFooter } from '@/lib/storeContent';
import { fontStack } from '@/lib/themePresets';
import { ProductListing } from '@/components/storefront/ProductListing';
import { ListingFilters, ListingSort } from '@/lib/productListing';
import { categoryOptions } from '@/lib/productCollections';
import { StoreNavigation } from '@/components/storefront/StoreNavigation';
import { ShopperSignIn } from '@/components/storefront/ShopperSignIn';
import { ShopperHeaderControls } from '@/components/storefront/ShopperHeaderControls';
import { CartProvider } from '@/hooks/useCart';
import { SkipLink } from '@/components/ui/skip-link';
import type { StorefrontStore } from '@/lib/stores/paths';

interface Props {
  components: StoreComponent[];
  theme: StoreTheme;
  store: StorefrontStore;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
  // True when the address names a page that doesn't exist. `components` always
  // means the blocks of the page being shown.
  pageNotFound: boolean;
  // Slug of the page being shown; null means Home.
  activeSlug: string | null;
  navigation: StoreNavigationConfig | null;
  // When set, the product results page replaces the page blocks.
  listing?: { query: string; sort: ListingSort; filters?: ListingFilters };
  // True in the owner's draft preview: forms show but store nothing.
  preview?: boolean;
  offline?: boolean;
  // Replaces the page content (used by the cart, checkout and order pages).
  custom?: React.ReactNode;
}

function StorefrontFrame({ components, theme, store, products, productsLoading, pages, basePath, pageNotFound, activeSlug, navigation, listing, preview = false, offline = false, custom }: Props) {
  // The shopper's controls go in the navigation's top bar when it has one (header or navbar), as in most shops;
  // with a sidebar or no navigation they stay at the top of the page. The owner's preview has none.
  const inTopBar = !!navigation && navigation.style !== 'sidebar';
  const shopper = preview || offline ? null : inTopBar ? <ShopperHeaderControls handle={store.handle} /> : <ShopperSignIn handle={store.handle} />;
  const Content = preview ? 'div' : 'main';
  const stateTextColor = readableTextOn(theme.backgroundColor);
  const sharedFooter = normalizeSharedFooter(theme.sharedFooter);
  const departments = navigation?.style === 'header' && theme.showCategoryLinks === true && !offline
    ? categoryOptions(products).slice(0, 8)
    : [];
  return (
    <div
      className={`min-h-screen w-full transition-colors duration-300 ${navigation?.style === 'sidebar' ? 'flex flex-col md:flex-row' : ''}`}
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}
    >
      {!preview && <SkipLink target="store-content" />}
      <StoreNavigation navigation={navigation} pages={pages} basePath={basePath} activeSlug={activeSlug} theme={theme} actions={inTopBar ? shopper : undefined} offline={offline} departments={departments} listingCategory={listing?.filters?.category} />
      <div className="flex w-full min-w-0 flex-col" style={{ fontFamily: fontStack(theme) }}>
        <div className="mx-auto w-full max-w-7xl min-w-0 flex-1 break-words p-3 md:p-6">
          {!inTopBar && shopper}
          <Content id={preview ? undefined : 'store-content'} tabIndex={preview ? undefined : -1}>
            {offline && (
              <p role="status" className="mb-4 rounded-md border border-current p-3 text-sm">
                Showing the saved storefront. Reload when you’re back online to shop.
              </p>
            )}
            {custom ? (
              custom
            ) : listing ? (
              <ProductListing products={products} isLoading={productsLoading} query={listing.query} sort={listing.sort} basePath={basePath} filters={listing.filters} offline={offline} />
            ) : pageNotFound ? (
              <div className="p-10 text-center" style={{ color: stateTextColor }}>
                <p>We couldn&apos;t find that page.</p>
                <a href={basePath} className="mt-4 inline-block font-medium underline">
                  Back to home
                </a>
              </div>
            ) : components.length === 0 ? (
              <div className="p-10 text-center" style={{ color: stateTextColor }}>
                {activeSlug === null ? "This store hasn't been set up yet." : "This page doesn't have any content yet."}
              </div>
            ) : (
              <div className="grid grid-cols-12 gap-4">
                {components.filter(({ type }) => !offline || (type !== 'CONTACT_FORM' && type !== 'NEWSLETTER')).map((component) => (
                  <ComponentRenderer
                    key={component.id}
                    component={component}
                    theme={theme}
                    store={store}
                    products={products}
                    productsLoading={productsLoading}
                    pages={pages}
                    basePath={basePath}
                    preview={preview}
                  />
                ))}
              </div>
            )}
          </Content>
        </div>
        <footer className="mt-8">
          {sharedFooter && (
            <div className="mx-auto max-w-7xl px-3 pb-6 md:px-6">
              <FooterBlock {...sharedFooter} layout={DEFAULT_LAYOUT} theme={theme} pages={pages} basePath={basePath} interactive />
            </div>
          )}
          <div className="px-4 py-6 text-center text-xs" style={{ backgroundColor: theme.primaryColor, color: readableTextOn(theme.primaryColor) }}>
            Powered by SoroCart · Built on Stellar
          </div>
        </footer>
      </div>
    </div>
  );
}

// The cart belongs to the live store only: the owner's preview has no cart and makes no cart request.
export function StorefrontView(props: Props) {
  const frame = <StorefrontFrame {...props} />;
  return props.preview || props.offline ? frame : <CartProvider handle={props.store.handle}>{frame}</CartProvider>;
}
