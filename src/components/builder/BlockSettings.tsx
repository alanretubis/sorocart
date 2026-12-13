'use client';

import React, { useState } from 'react';
import { StoreComponent, StorePage } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LayoutSettings } from './settings/LayoutSettings';
import { HeroSettings } from './settings/HeroSettings';
import { TextBlockSettings } from './settings/TextBlockSettings';
import { ProductGridSettings } from './settings/ProductGridSettings';
import { ContactFormSettings } from './settings/ContactFormSettings';
import { ImageSettings } from './settings/ImageSettings';
import { ButtonSettings } from './settings/ButtonSettings';
import { NoticeBannerSettings } from './settings/NoticeBannerSettings';
import { DividerSettings } from './settings/DividerSettings';
import { FeatureStripSettings } from './settings/FeatureStripSettings';
import { GallerySettings } from './settings/GallerySettings';
import { FooterSettings } from './settings/FooterSettings';
import { ProductRowSettings } from './settings/ProductRowSettings';
import { PromoRailSettings } from './settings/PromoRailSettings';
import { NewsletterSettings } from './settings/NewsletterSettings';
import { FaqSettings } from './settings/FaqSettings';
import { TestimonialsSettings } from './settings/TestimonialsSettings';

interface Props {
  component: StoreComponent;
  pages: StorePage[];
  // The store's products, for settings that pick from them.
  products?: ProductDTO[];
  onChange: (component: StoreComponent) => void;
}

export const BlockSettings = ({ component, pages, products = [], onChange }: Props) => {
  // Every field builds its change from the props it was rendered with and calls
  // onChange in the same event, so a keystroke reaches the draft synchronously.
  let fields: React.ReactNode = null;
  switch (component.type) {
    case 'HERO':
      fields = <HeroSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'TEXT_BLOCK':
      fields = <TextBlockSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'PRODUCT_GRID':
      fields = <ProductGridSettings component={component} pages={pages} products={products} onChange={onChange} />;
      break;
    case 'IMAGE':
      fields = <ImageSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'BUTTON':
      fields = <ButtonSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'NOTICE_BANNER':
      fields = <NoticeBannerSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'DIVIDER':
      fields = <DividerSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'FEATURE_STRIP':
      fields = <FeatureStripSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'FAQ':
      fields = <FaqSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'TESTIMONIALS':
      fields = <TestimonialsSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'GALLERY':
      fields = <GallerySettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'FOOTER':
      fields = <FooterSettings id={component.id} value={component.props} pages={pages} onChange={(props) => onChange({ ...component, props })} />;
      break;
    case 'PRODUCT_ROW':
      fields = <ProductRowSettings component={component} pages={pages} products={products} onChange={onChange} />;
      break;
    case 'PROMO_RAIL':
      fields = <PromoRailSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'CONTACT_FORM':
      fields = <ContactFormSettings component={component} pages={pages} onChange={onChange} />;
      break;
    case 'NEWSLETTER':
      fields = <NewsletterSettings component={component} onChange={onChange} />;
      break;
  }

  const [tab, setTab] = useState('content');

  // Keys typed here (Space, Enter) must never reach a drag sensor; the drag
  // listeners live on the handle only, and this stop is a second guard.
  return (
    <div
      className="mt-2 p-4 bg-white text-slate-800 rounded-lg border border-slate-200 shadow-sm flex flex-col gap-3"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full">
          <TabsTrigger value="content" className="flex-1">Content</TabsTrigger>
          <TabsTrigger value="layout" className="flex-1">Layout</TabsTrigger>
        </TabsList>
        {/* Both panels stay mounted so switching tabs never remounts the fields. */}
        <TabsContent value="content" forceMount hidden={tab !== 'content'}>
          <div className="flex flex-col gap-3">{fields}</div>
        </TabsContent>
        <TabsContent value="layout" forceMount hidden={tab !== 'layout'}>
          <LayoutSettings component={component} onChange={onChange} />
        </TabsContent>
      </Tabs>
    </div>
  );
};
