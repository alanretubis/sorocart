import { BlockLayout, LinkTarget, StoreComponent, StoreDraft, StoreTheme } from '@/types/store';
import { DEFAULT_LAYOUT } from '@/lib/blockLayout';
import { HOME_PAGE_ID } from '@/lib/storeContent';
import { DEFAULT_THEME } from '@/hooks/useStoreLayout';

// A starting point for a new store. `build` makes a fresh draft each time, with
// every block, page and link id taken from `newId`, so two stores built from
// the same template never share an id.
export interface StoreTemplate {
  id: 'marketplace' | 'blank';
  name: string;
  description: string;
  build: (newId: () => string) => StoreDraft;
}

// Dark slate text on light grey (about 13:1) with a warm amber primary. Amber
// heroes get dark text from readableTextOn.
const MARKETPLACE_THEME: StoreTheme = {
  primaryColor: '#f59e0b',
  backgroundColor: '#f3f4f6',
  textColor: '#1e293b',
  fontFamily: 'Inter',
};

// A third of the row; a small minimum height makes the three boxes in a row
// the same height instead of each hugging its own text.
const third: BlockLayout = { ...DEFAULT_LAYOUT, span: 4, minHeight: 'sm' };

const hero = (id: string, position: number, title: string, subtitle: string, button?: { label: string; link: LinkTarget }): StoreComponent => ({
  id,
  position,
  type: 'HERO',
  props: { title, subtitle, buttonLabel: button?.label ?? '', buttonLink: button?.link ?? null, align: 'center' },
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
      hero(newId(), 0, 'Everything you need, delivered', 'Everyday essentials, new arrivals and weekly deals, all in one place.', {
        label: 'Shop deals',
        link: toDeals,
      }),
      grid(newId(), 1, 'Featured products', true),
      // The highlights sit between the two grids so the grids don't run together.
      highlight(newId(), 2, 'Fast delivery', 'Orders are packed quickly and sent straight to your door.'),
      highlight(newId(), 3, 'Easy returns', 'Not quite right? Sending an item back is simple.'),
      highlight(newId(), 4, 'Secure payments on Stellar', 'Pay with Stellar assets. Every payment is confirmed on the network.'),
      grid(newId(), 5, "Today's picks", false),
    ],
    pages: [
      {
        id: dealsId,
        title: 'Deals',
        slug: 'deals',
        components: [
          hero(newId(), 0, "This week's deals", 'Limited-time prices on popular items. Check back often for new offers.'),
          grid(newId(), 1, 'On sale now', false),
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
      style: 'navbar',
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
      "A ready-to-edit shop: a promotional banner, Featured products, Today's picks and three highlights on Home, a Deals page, a Contact page and a navigation bar.",
    build: buildMarketplace,
  },
  {
    id: 'blank',
    name: 'Blank',
    description: 'An empty Home page with the default theme. Add your own blocks and pages.',
    build: () => ({ components: [], theme: { ...DEFAULT_THEME }, pages: [], navigation: null }),
  },
];

export const DEFAULT_TEMPLATE_ID = 'marketplace';
