import { FeatureItem, FooterColumn, GalleryImage, LinkTarget, PromoCard, StoreComponent, StoreDraft, StorePage, StoreTheme, TestimonialItem } from '@/types/store';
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

const textBlock = (id: string, position: number, heading: string, content: string): StoreComponent => ({
  id,
  position,
  type: 'TEXT_BLOCK',
  props: { heading, content },
});

const contactForm = (id: string, intro: string): StoreComponent => ({
  id,
  position: 0,
  type: 'CONTACT_FORM',
  props: { heading: 'Contact us', intro },
});

const gallery = (newId: () => string, position: number, heading: string, images: Omit<GalleryImage, 'id'>[]): StoreComponent => ({
  id: newId(),
  position,
  type: 'GALLERY',
  props: { heading, columns: 4, images: images.map((i) => ({ ...i, id: newId() })) },
});

const testimonials = (newId: () => string, position: number, heading: string, items: Omit<TestimonialItem, 'id'>[]): StoreComponent => ({
  id: newId(),
  position,
  type: 'TESTIMONIALS',
  props: { heading, items: items.map((i) => ({ ...i, id: newId() })) },
});

// The page plan Retail and Clothing share: Home plus Shop (all products with
// search), About and Contact, and a header linking all four. `home` gets the
// links so it can point its buttons and cards at Shop.
interface ShopLinks {
  home: LinkTarget;
  shop: LinkTarget;
  about: LinkTarget;
  contact: LinkTarget;
}
interface ShopPlan {
  theme: StoreTheme;
  shopIntro: string;
  about: { heading: string; content: string }[];
  contactIntro: string;
  home: (links: ShopLinks) => StoreComponent[];
}
function buildShop(newId: () => string, plan: ShopPlan): StoreDraft {
  const ids = { shop: newId(), about: newId(), contact: newId() };
  const links: ShopLinks = {
    home: { kind: 'page', pageId: HOME_PAGE_ID },
    shop: { kind: 'page', pageId: ids.shop },
    about: { kind: 'page', pageId: ids.about },
    contact: { kind: 'page', pageId: ids.contact },
  };
  const components = plan.home(links);
  const pages: StorePage[] = [
    {
      id: ids.shop,
      title: 'Shop',
      slug: 'shop',
      components: [hero(newId(), 0, 'Shop', plan.shopIntro), grid(newId(), 1, 'All products', true)],
    },
    {
      id: ids.about,
      title: 'About',
      slug: 'about',
      components: plan.about.map((t, i) => textBlock(newId(), i, t.heading, t.content)),
    },
    { id: ids.contact, title: 'Contact', slug: 'contact', components: [contactForm(newId(), plan.contactIntro)] },
  ];
  const navLabels = [['Home', links.home], ['Shop', links.shop], ['About', links.about], ['Contact', links.contact]] as const;
  return {
    theme: { ...plan.theme },
    components,
    pages,
    navigation: { style: 'header', brand: 'My Store', links: navLabels.map(([label, target]) => ({ id: newId(), label, target })) },
  };
}

// The footer both shops use: the four pages under two headings.
const shopFooter = (newId: () => string, position: number, l: ShopLinks): StoreComponent =>
  footer(newId, position, '© My Store', [
    { heading: 'Shop', links: [{ label: 'Home', target: l.home }, { label: 'All products', target: l.shop }] },
    { heading: 'About', links: [{ label: 'Our story', target: l.about }, { label: 'Contact', target: l.contact }] },
  ]);

// Near-black on a cool off-white (about 17:1) with one teal accent; white
// reads on the teal at about 5.5:1, so buttons stay readable.
const RETAIL_THEME: StoreTheme = {
  primaryColor: '#0f766e',
  backgroundColor: '#f8fafc',
  textColor: '#0f172a',
  fontFamily: 'Inter',
};

function buildRetail(newId: () => string): StoreDraft {
  const pictures = STARTER_MEDIA.retail.promos;
  return buildShop(newId, {
    theme: RETAIL_THEME,
    shopIntro: 'Everything in the store, in one place. Search to find something quickly.',
    about: [
      { heading: 'About us', content: 'Tell shoppers who you are, what you sell and why. Replace this text with your own story.' },
      { heading: 'How we work', content: 'Describe where your products come from, how you choose them and how orders are packed and sent.' },
    ],
    contactIntro: "Questions about an order or a product? Send us a message and we'll get back to you.",
    home: (l) => [
      hero(newId(), 0, 'Good things for every day', 'Home goods, kitchen basics and gifts, chosen with care.', { label: 'Shop now', link: l.shop }, STARTER_MEDIA.retail.hero),
      promoRail(newId, 1, 'Shop by department', [
        // Promo picture k shows gift, tag, cart, bag (MEDIA_ICONS order), so each department fits its picture.
        { heading: 'Gifts', subline: 'Ideas for every occasion', imageUrl: pictures[0], background: '#ffffff', link: l.shop },
        { heading: 'Offers', subline: 'Bundles and current offers', imageUrl: pictures[1], background: '#ccfbf1', link: l.shop },
        { heading: 'Kitchen & Pantry', subline: 'Tools, tableware and basics', imageUrl: pictures[2], background: '#fef3c7', link: l.shop },
        { heading: 'Home & Living', subline: 'Bags, storage and decor', imageUrl: pictures[3], background: '#e0e7ff', link: l.shop },
      ]),
      productRow(newId(), 2, 'Our picks'),
      // Placeholder copy the owner replaces with their own terms.
      featureStrip(newId, 3, [
        { icon: 'truck', title: 'Delivery', text: 'Tell shoppers how and when their orders arrive.' },
        { icon: 'rotate-ccw', title: 'Returns', text: 'Explain how returns work at your store.' },
        { icon: 'headset', title: 'Support', text: 'Say how shoppers can reach you with a question.' },
      ]),
      newsletter(newId(), 4, 'Stay in the loop', 'Hear about new products and offers first.'),
      shopFooter(newId, 5, l),
    ],
  });
}

// Warm stone text on a cream page (about 14:1); the terracotta accent takes
// white text at about 7:1. Montserrat is the softest of the supported fonts.
const CLOTHING_THEME: StoreTheme = {
  primaryColor: '#9a3412',
  backgroundColor: '#fffbeb',
  textColor: '#292524',
  fontFamily: 'Montserrat',
};

function buildClothing(newId: () => string): StoreDraft {
  const pictures = STARTER_MEDIA.clothing.promos;
  return buildShop(newId, {
    theme: CLOTHING_THEME,
    shopIntro: 'Browse the whole collection. Search by name to find a piece.',
    about: [
      { heading: 'About us', content: 'Tell shoppers about your label: who designs the clothes, what they are made of and who they are for.' },
      { heading: 'Sizing and care', content: 'Explain how your sizes run and how to look after each fabric. Replace this text with your own guide.' },
    ],
    contactIntro: "Questions about sizing, an order or a piece? Send us a message and we'll get back to you.",
    home: (l) => [
      hero(newId(), 0, 'Clothes you will love to wear', 'Easy pieces in soft fabrics, made for every season.', { label: 'Shop the collection', link: l.shop }, STARTER_MEDIA.clothing.hero),
      promoRail(newId, 1, 'Shop by collection', [
        // Promo picture k shows dress, hanger, stack, shirt, so each collection fits its picture.
        { heading: 'Dresses', subline: 'Day to evening', imageUrl: pictures[0], background: '#fce7f3', link: l.shop },
        { heading: 'New in', subline: 'Fresh on the rail', imageUrl: pictures[1], background: '#ffedd5', link: l.shop },
        { heading: 'Knitwear', subline: 'Soft, folded layers', imageUrl: pictures[2], background: '#fef3c7', link: l.shop },
        { heading: 'Shirts & Tops', subline: 'Easy everyday basics', imageUrl: pictures[3], background: '#ecfccb', link: l.shop },
      ]),
      productRow(newId(), 2, 'New arrivals'),
      gallery(newId, 3, 'Lookbook', [
        { imageUrl: pictures[0], alt: 'Placeholder lookbook picture: a dress on a warm background' },
        { imageUrl: pictures[1], alt: 'Placeholder lookbook picture: a hanger on a warm background' },
        { imageUrl: pictures[2], alt: 'Placeholder lookbook picture: a stack of folded knitwear' },
        { imageUrl: pictures[3], alt: 'Placeholder lookbook picture: a shirt on a warm background' },
      ]),
      // Placeholder quotes: the owner replaces them with real customer words.
      testimonials(newId, 4, 'What customers say', [
        { quote: 'Replace this with a short quote from a customer about fit or fabric.', name: 'Customer name', place: 'Their town' },
        { quote: 'A second quote helps shoppers trust your store. Add one here.', name: 'Customer name', place: 'Their town' },
        { quote: 'Keep quotes short and true to what customers told you.', name: 'Customer name', place: 'Their town' },
      ]),
      newsletter(newId(), 5, 'Join the list', 'Hear about new collections first.'),
      shopFooter(newId, 6, l),
    ],
  });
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
    id: 'retail',
    name: 'Retail',
    description:
      'A clean general shop in teal: a banner, departments, Our picks and store highlights on Home, plus Shop, About and Contact pages and a header.',
    category: 'general',
    thumbnail: STARTER_MEDIA.retail.thumb,
    // Product picture k shows MEDIA_ICONS.retail[k % 4]: bag, gift, tag, cart, so each name fits its picture.
    sampleProducts: samples(STARTER_MEDIA.retail.products, [
      { name: 'Everyday tote', price: 15, inventory: 20 },
      { name: 'Gift hamper', price: 40, inventory: 5 },
      { name: 'Store voucher', price: 25, inventory: 50 },
      { name: 'Weekly shop bundle', price: 32, inventory: 10 },
      { name: 'Paper shopping bag', price: 2.5, inventory: 100 },
      { name: 'Gift wrap set', price: 8, inventory: 30 },
      { name: 'Luggage tag set', price: 9, inventory: 25 },
      { name: 'Pantry basket', price: 28, inventory: 8 },
    ]),
    build: buildRetail,
  },
  {
    id: 'clothing',
    name: 'Clothing',
    description:
      'A warm fashion shop: a large banner, collections, New arrivals, a lookbook and customer quotes on Home, plus Shop, About and Contact pages and a header.',
    category: 'fashion',
    thumbnail: STARTER_MEDIA.clothing.thumb,
    // Product picture k shows MEDIA_ICONS.clothing[k % 4]: shirt, dress, hanger, stack, so each name fits its picture.
    sampleProducts: samples(STARTER_MEDIA.clothing.products, [
      { name: 'Linen shirt', price: 30, inventory: 12 },
      { name: 'Summer dress', price: 45, inventory: 8 },
      { name: 'Wooden hanger set', price: 10, inventory: 30 },
      { name: 'Folded tee pack', price: 24, inventory: 15 },
      { name: 'Oxford shirt', price: 35, inventory: 10 },
      { name: 'Wrap dress', price: 52, inventory: 6 },
      { name: 'Velvet hanger pack', price: 12, inventory: 20 },
      { name: 'Folded knit stack', price: 60, inventory: 4 },
    ]),
    build: buildClothing,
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
