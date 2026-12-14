import React from 'react';
import { BlockLayout, StoreComponent, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { backgroundOf, blockClasses, cornersClass, layoutOf, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { ProductGridBlock } from '@/components/builder/ProductGridBlock';
import { HeroBlock } from '@/components/builder/HeroBlock';
import { ImageBlock } from '@/components/builder/ImageBlock';
import { ButtonBlock } from '@/components/builder/ButtonBlock';
import { NoticeBannerBlock } from '@/components/builder/NoticeBannerBlock';
import { DividerBlock } from '@/components/builder/DividerBlock';
import { FeatureStripBlock } from '@/components/builder/FeatureStripBlock';
import { FaqBlock } from '@/components/builder/FaqBlock';
import { TestimonialsBlock } from '@/components/builder/TestimonialsBlock';
import { ProductRowBlock } from '@/components/builder/ProductRowBlock';
import { PromoRailBlock } from '@/components/builder/PromoRailBlock';
import { GalleryBlock } from '@/components/builder/GalleryBlock';
import { FooterBlock } from '@/components/builder/FooterBlock';
import { ContactFormBlock } from '@/components/builder/ContactFormBlock';
import { NewsletterBlock } from '@/components/builder/NewsletterBlock';
import type { StorefrontStore } from '@/lib/stores/paths';

interface Props {
  component: StoreComponent;
  theme: StoreTheme;
  store: StorefrontStore;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
  // False on the builder canvas, where a button must never navigate away.
  interactive?: boolean;
  // True in the owner's draft preview, where a form must not store anything.
  preview?: boolean;
  // False when the caller supplies the grid cell itself (the canvas does, so the
  // sortable item is the cell).
  wrap?: boolean;
}

// Owner text is only ever rendered as React text children, never as HTML.
export const ComponentRenderer = ({ wrap = true, ...props }: Props) => {
  const block = <Block {...props} />;
  return wrap ? <div className={`${blockClasses(layoutOf(props.component))} empty:hidden`}>{block}</div> : block;
};

const Block = ({ component, theme, store, products, productsLoading, pages, basePath, interactive = true, preview = false }: Props) => {
  const layout: BlockLayout = layoutOf(component);
  const background = backgroundOf(layout);
  switch (component.type) {
    case 'HERO':
      return <HeroBlock {...component.props} layout={layout} theme={theme} pages={pages} basePath={basePath} interactive={interactive} />;
    case 'PRODUCT_GRID':
      return (
        <ProductGridBlock
          products={products}
          isLoading={productsLoading}
          heading={component.props.heading}
          showSearch={component.props.showSearch}
          columns={component.props.columns}
          collection={component.props}
          layout={layout}
        />
      );
    case 'PRODUCT_ROW':
      return <ProductRowBlock {...component.props} layout={layout} theme={theme} products={products} isLoading={productsLoading} basePath={basePath} interactive={interactive} />;
    case 'PROMO_RAIL':
      return <PromoRailBlock {...component.props} layout={layout} theme={theme} pages={pages} basePath={basePath} interactive={interactive} />;
    case 'TEXT_BLOCK':
      return (
        <div
          className={`${paddingClass(layout, 'p-6')} border text-left ${cornersClass(layout, 'rounded-md')} my-2 shadow-sm`}
          style={{
            backgroundColor: background ?? theme.backgroundColor,
            color: background ? readableTextOn(background) : theme.textColor,
            borderColor: theme.primaryColor,
          }}
        >
          {component.props.heading && <h2 className="text-xl font-bold mb-2 break-words">{component.props.heading}</h2>}
          <p className={`whitespace-pre-wrap break-words ${component.props.heading ? '' : 'italic'}`}>{component.props.content}</p>
        </div>
      );
    case 'IMAGE':
      return (
        <div
          className={`${paddingClass(layout, 'p-0')} ${cornersClass(layout, 'rounded-md')}`}
          style={background ? { backgroundColor: background, color: readableTextOn(background) } : undefined}
        >
          <ImageBlock src={component.props.imageUrl} alt={component.props.alt} caption={component.props.caption} aspect={component.props.aspect} placeholder={!interactive} />
        </div>
      );
    case 'BUTTON':
      return <ButtonBlock {...component.props} layout={layout} theme={theme} pages={pages} basePath={basePath} interactive={interactive} />;
    case 'NOTICE_BANNER':
      return <NoticeBannerBlock {...component.props} storeKey={store.ownerWallet} blockId={component.id} layout={layout} pages={pages} basePath={basePath} interactive={interactive} />;
    case 'DIVIDER':
      return <DividerBlock {...component.props} layout={layout} theme={theme} />;
    case 'FEATURE_STRIP':
      return <FeatureStripBlock {...component.props} layout={layout} theme={theme} interactive={interactive} />;
    case 'FAQ':
      return <FaqBlock {...component.props} layout={layout} theme={theme} interactive={interactive} />;
    case 'TESTIMONIALS':
      return <TestimonialsBlock {...component.props} layout={layout} theme={theme} interactive={interactive} />;
    case 'GALLERY':
      return <GalleryBlock {...component.props} layout={layout} theme={theme} interactive={interactive} />;
    case 'FOOTER':
      return <FooterBlock {...component.props} layout={layout} theme={theme} pages={pages} basePath={basePath} interactive={interactive} />;
    case 'CONTACT_FORM':
      return <ContactFormBlock handle={store.handle} heading={component.props.heading} intro={component.props.intro} layout={layout} />;
    case 'NEWSLETTER':
      return <NewsletterBlock {...component.props} layout={layout} theme={theme} handle={store.handle} interactive={interactive} preview={preview} />;
    default:
      return <div className="p-4 bg-red-100 text-red-500 rounded-lg my-4">Unknown Component</div>;
  }
};
