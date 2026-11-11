import { BlockLayout, LinkTarget, StoreComponent, StoreDraft, StoreTheme } from '@/types/store';
import { DEFAULT_LAYOUT } from '@/lib/blockLayout';
import { HOME_PAGE_ID } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { STARTER_MEDIA, TemplateId } from '@/lib/starterMedia';
import { ProductDTO } from '@/types/product';

// The picker's filter chips. Blank belongs to none and shows only under All.
export type TemplateCategory = 'general' | 'fashion' | 'beauty' | 'sports';

// A product a template can add to an empty store; the API gives it its id.
export type SampleProduct = Omit<ProductDTO, 'id'>;

// The whole marking of a sample: its name starts with exactly this, so
// "Remove sample products" can find them without a schema change.
export const SAMPLE_PREFIX = 'Sample: ';

export const isSampleProduct = (p: { name: string }): boolean => p.name.startsWith(SAMPLE_PREFIX);

// A starting point for a new store. `build` makes a fresh draft each time, with
// every block, page and link id taken from `newId`, so two stores built from
// the same template never share an id.
export interface StoreTemplate {
  id: TemplateId;
  name: string;
  description: string;
  category: TemplateCategory | null;
  // A bundled /media/ picture shown on the picker card, or none.
  thumbnail: string | null;
  // Added only when the owner ticks the box and the store has no products.
  sampleProducts: readonly SampleProduct[];
  build: (newId: () => string) => StoreDraft;
}

// Near-black text on a light grey page (about 16:1) with a deep navy primary.
// A navy hero gets white text from readableTextOn.
const MARKETPLACE_THEME: StoreTheme = {
  primaryColor: '#232f3e',
  backgroundColor: '#eaeded',
  textColor: '#0f1111',
  fontFamily: 'Inter',
};

// A third of the row; a small minimum height makes the three boxes in a row
// the same height instead of each hugging its own text.
const third: BlockLayout = { ...DEFAULT_LAYOUT, span: 4, minHeight: 'sm', background: '#ffffff' };

const hero = (id: string, position: number, title: string, subtitle: string, button?: { label: string; link: LinkTarget }): StoreComponent => ({
  id,
  position,
  type: 'HERO',
  props: { title, subtitle, buttonLabel: button?.label ?? '', buttonLink: button?.link ?? null, align: 'left' },
});

const grid = (id: string, position: number, heading: string, showSearch: boolean): StoreComponent => ({
  id,
  position,
  type: 'PRODUCT_GRID',
  props: { heading, showSearch, columns: 4 },
});

const highlight = (id: string, position: number, heading: string, content: string): StoreComponent => ({
  id,
  position,
  type: 'TEXT_BLOCK',
  props: { heading, content },
  layout: { ...third },
});

function buildMarketplace(newId: () => string): StoreDraft {
  const dealsId = newId();
  const contactId = newId();
  const toDeals: LinkTarget = { kind: 'page', pageId: dealsId };
  return {
    theme: { ...MARKETPLACE_THEME },
    components: [
      hero(newId(), 0, 'Everything you need, delivered', 'Everyday essentials and new arrivals, all in one place.', {
        label: 'Shop deals',
        link: toDeals,
      }),
      grid(newId(), 1, 'Featured products', true),
      // Placeholder copy: the owner replaces it with their own delivery and
      // returns details, so it describes rather than promises.
      highlight(newId(), 2, 'Fast delivery', 'Tell shoppers how and when their orders arrive.'),
      highlight(newId(), 3, 'Easy returns', 'Explain how returns work at your store.'),
      highlight(newId(), 4, 'Secure payments on Stellar', 'Pay with Stellar assets. Every payment is confirmed on the network.'),
    ],
    pages: [
      {
        id: dealsId,
        title: 'Deals',
        slug: 'deals',
        components: [
          hero(newId(), 0, 'Deals', 'Browse the latest products from our store.'),
          grid(newId(), 1, 'All products', false),
        ],
      },
      {
        id: contactId,
        title: 'Contact',
        slug: 'contact',
        components: [
          {
            id: newId(),
            position: 0,
            type: 'CONTACT_FORM',
            props: { heading: 'Contact us', intro: "Questions about an order or a product? Send us a message and we'll get back to you." },
          },
        ],
      },
    ],
    navigation: {
      style: 'header',
      brand: 'My Store',
      links: [
        { id: newId(), label: 'Home', target: { kind: 'page', pageId: HOME_PAGE_ID } },
        { id: newId(), label: 'Deals', target: toDeals },
        { id: newId(), label: 'Contact', target: { kind: 'page', pageId: contactId } },
      ],
    },
  };
}

export const STORE_TEMPLATES: readonly StoreTemplate[] = [
  {
    id: 'marketplace',
    name: 'Marketplace',
    description:
      "A ready-to-edit shop: a promotional banner, Featured products and three highlights on Home, a Deals page, a Contact page and a header with product search.",
    category: 'general',
    thumbnail: STARTER_MEDIA.marketplace.thumb,
    sampleProducts: [],
    build: buildMarketplace,
  },
  {
    id: 'blank',
    name: 'Blank',
    description: 'An empty Home page with the default theme. Add your own blocks and pages.',
    category: null,
    thumbnail: null,
    sampleProducts: [],
    build: () => ({ components: [], theme: { ...DEFAULT_THEME }, pages: [], navigation: null }),
  },
];

export const DEFAULT_TEMPLATE_ID: TemplateId = 'marketplace';
