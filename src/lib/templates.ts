import { FeatureItem, FooterColumn, LinkTarget, PromoCard, StoreComponent, StoreDraft, StoreTheme } from '@/types/store';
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

const hero = (
  id: string,
  position: number,
  title: string,
  subtitle: string,
  button?: { label: string; link: LinkTarget },
  imageUrl?: string,
): StoreComponent => ({
  id,
  position,
  type: 'HERO',
  props: { title, subtitle, buttonLabel: button?.label ?? '', buttonLink: button?.link ?? null, align: 'left', ...(imageUrl ? { imageUrl } : {}) },
});

const grid = (id: string, position: number, heading: string, showSearch: boolean): StoreComponent => ({
  id,
  position,
  type: 'PRODUCT_GRID',
  props: { heading, showSearch, columns: 4 },
});


// A card's text colour comes from readableTextOn(background), so each colour
// here is light enough for dark text at 4.5:1 or more.
type CardSpec = Omit<PromoCard, 'id' | 'finePrint'>;
const promoRail = (newId: () => string, position: number, heading: string, cards: CardSpec[]): StoreComponent => ({
  id: newId(),
  position,
  type: 'PROMO_RAIL',
  props: { heading, cards: cards.map((c) => ({ ...c, id: newId(), finePrint: '' })) },
});

const productRow = (id: string, position: number, heading: string): StoreComponent => ({
  id,
  position,
  type: 'PRODUCT_ROW',
  props: { heading, source: 'all', productIds: [], limit: 8, showSeeAll: true, seeAllLabel: 'See all' },
});

const featureStrip = (newId: () => string, position: number, items: Omit<FeatureItem, 'id'>[]): StoreComponent => ({
  id: newId(),
  position,
  type: 'FEATURE_STRIP',
  props: { items: items.map((i) => ({ ...i, id: newId() })) },
});

const newsletter = (id: string, position: number, heading: string, intro: string): StoreComponent => ({
  id,
  position,
  type: 'NEWSLETTER',
  props: { heading, intro, buttonLabel: 'Subscribe', successMessage: 'Thanks for subscribing!' },
});

type ColumnSpec = { heading: string; links: { label: string; target: LinkTarget }[] };
const footer = (newId: () => string, position: number, copyright: string, columns: ColumnSpec[]): StoreComponent => ({
  id: newId(),
  position,
  type: 'FOOTER',
  props: {
    columns: columns.map((c): FooterColumn => ({ id: newId(), heading: c.heading, links: c.links.map((l) => ({ id: newId(), ...l })) })),
    copyright,
    backToTop: true,
  },
});

// One sentence every sample shares, so the owner knows it is theirs to change.
const SAMPLE_NOTE = 'A sample product to show how your store looks; edit it or delete it.';
const samples = (images: readonly string[], items: { name: string; price: number; inventory: number }[]): SampleProduct[] =>
  items.map((item, i) => ({
    name: `${SAMPLE_PREFIX}${item.name}`,
    description: SAMPLE_NOTE,
    priceAmount: item.price,
    priceAssetCode: 'XLM',
    imageUrl: images[i] ?? null,
    inventory: item.inventory,
    lowStockThreshold: 3,
  }));

function buildMarketplace(newId: () => string): StoreDraft {
  const dealsId = newId();
  const contactId = newId();
  const home: LinkTarget = { kind: 'page', pageId: HOME_PAGE_ID };
  const toDeals: LinkTarget = { kind: 'page', pageId: dealsId };
  const toContact: LinkTarget = { kind: 'page', pageId: contactId };
  const pictures = STARTER_MEDIA.marketplace.promos;
  return {
    theme: { ...MARKETPLACE_THEME },
    components: [
      hero(
        newId(),
        0,
        'Everything you need, delivered',
        'Everyday essentials and new arrivals, all in one place.',
        { label: 'Shop deals', link: toDeals },
        STARTER_MEDIA.marketplace.hero,
      ),
      promoRail(newId, 1, 'Shop by department', [
        { heading: 'Home', subline: 'Kitchen, living and storage', imageUrl: pictures[0], background: '#ffffff', link: toDeals },
        { heading: 'Electronics', subline: 'Audio, chargers and gadgets', imageUrl: pictures[1], background: '#e0f2fe', link: toDeals },
        { heading: 'Fashion', subline: 'Bags, basics and accessories', imageUrl: pictures[2], background: '#fef3c7', link: toDeals },
        { heading: 'Gifts', subline: 'Ideas for every occasion', imageUrl: pictures[3], background: '#dcfce7', link: toDeals },
      ]),
      productRow(newId(), 2, 'Deals of the day'),
      grid(newId(), 3, 'Featured products', true),
      // Placeholder copy: the owner replaces it with their own delivery and
      // returns details, so it describes rather than promises.
      featureStrip(newId, 4, [
        { icon: 'truck', title: 'Fast delivery', text: 'Tell shoppers how and when their orders arrive.' },
        { icon: 'rotate-ccw', title: 'Easy returns', text: 'Explain how returns work at your store.' },
        { icon: 'shield-check', title: 'Secure payments on Stellar', text: 'Pay with Stellar assets. Every payment is confirmed on the network.' },
      ]),
      newsletter(newId(), 5, 'Stay in the loop', 'Hear about new arrivals and deals first.'),
      footer(newId, 6, '© My Store', [
        { heading: 'Shop', links: [{ label: 'Home', target: home }, { label: 'Deals', target: toDeals }] },
        { heading: 'Help', links: [{ label: 'Contact', target: toContact }] },
      ]),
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
        { id: newId(), label: 'Home', target: home },
        { id: newId(), label: 'Deals', target: toDeals },
        { id: newId(), label: 'Contact', target: toContact },
      ],
    },
  };
}

export const STORE_TEMPLATES: readonly StoreTemplate[] = [
  {
    id: 'marketplace',
    name: 'Marketplace',
    description:
      'A ready-to-edit general store: a banner, departments, a deals row, Featured products and store highlights on Home, a Deals page, a Contact page and a header with product search.',
    category: 'general',
    thumbnail: STARTER_MEDIA.marketplace.thumb,
    // Product picture k shows MEDIA_ICONS.marketplace[k % 4]: box, cart, bag, tag, so each name fits its picture.
    sampleProducts: samples(STARTER_MEDIA.marketplace.products, [
      { name: 'Gift box set', price: 24, inventory: 6 },
      { name: 'Everyday essentials bundle', price: 35, inventory: 10 },
      { name: 'Canvas tote bag', price: 12.5, inventory: 20 },
      { name: 'Gift card', price: 25, inventory: 50 },
      { name: 'Storage box', price: 14, inventory: 15 },
      { name: 'Pantry starter bundle', price: 29, inventory: 8 },
      { name: 'Market shopping bag', price: 9.5, inventory: 25 },
      { name: 'Mystery deal', price: 18, inventory: 12 },
    ]),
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
