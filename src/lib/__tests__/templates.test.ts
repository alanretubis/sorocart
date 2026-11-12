import { DEFAULT_TEMPLATE_ID, SAMPLE_PREFIX, STORE_TEMPLATES, StoreTemplate, isSampleProduct } from '@/lib/templates';
import { isBundledMediaPath } from '@/lib/storeContent';
import { IconName, STARTER_MEDIA, productIcon, promoIcon } from '@/lib/starterMedia';
import {
  HOME_PAGE_ID,
  normalizeComponents,
  normalizeNavigation,
  normalizePages,
  validateContent,
} from '@/lib/storeContent';
import fs from 'fs';
import path from 'path';
import { contrastRatio, layoutOf, readableTextOn } from '@/lib/blockLayout';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { ComponentType, LinkTarget, StoreComponent, StoreDraft } from '@/types/store';

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

const template = (id: StoreTemplate['id']): StoreTemplate => {
  const found = STORE_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`missing template ${id}`);
  return found;
};

// Every block in the draft: Home's, then each page's.
const blocksOf = (d: StoreDraft): StoreComponent[] => [...d.components, ...d.pages.flatMap((p) => p.components)];

// The ids of a block's own items (cards, features, footer columns and links ...).
const itemIds = (c: StoreComponent): string[] => {
  switch (c.type) {
    case 'FEATURE_STRIP':
    case 'FAQ':
    case 'TESTIMONIALS':
      return c.props.items.map((i) => i.id);
    case 'GALLERY':
      return c.props.images.map((i) => i.id);
    case 'PROMO_RAIL':
      return c.props.cards.map((k) => k.id);
    case 'FOOTER':
      return c.props.columns.flatMap((col) => [col.id, ...col.links.map((l) => l.id)]);
    default:
      return [];
  }
};

// Every link a draft can follow: block buttons, cards, footer links and navigation.
const linksOf = (d: StoreDraft): LinkTarget[] => [
  ...blocksOf(d).flatMap((c): (LinkTarget | null)[] => {
    switch (c.type) {
      case 'HERO':
        return [c.props.buttonLink];
      case 'BUTTON':
        return [c.props.link];
      case 'NOTICE_BANNER':
        return [c.props.link];
      case 'PROMO_RAIL':
        return c.props.cards.map((k) => k.link);
      case 'FOOTER':
        return c.props.columns.flatMap((col) => col.links.map((l) => l.target));
      default:
        return [];
    }
  }).flatMap((l) => (l ? [l] : [])),
  ...(d.navigation?.links.map((l) => l.target) ?? []),
];

// Every picture address a draft shows.
const imagesOf = (d: StoreDraft): string[] =>
  blocksOf(d).flatMap((c) => {
    switch (c.type) {
      case 'HERO':
        return c.props.imageUrl ? [c.props.imageUrl] : [];
      case 'IMAGE':
        return c.props.imageUrl ? [c.props.imageUrl] : [];
      case 'GALLERY':
        return c.props.images.map((i) => i.imageUrl).filter((u) => u !== '');
      case 'PROMO_RAIL':
        return c.props.cards.map((k) => k.imageUrl).filter((u) => u !== '');
      default:
        return [];
    }
  });

// Words a sample's name or a promo card's heading may use for the icon on its
// picture. Every icon has a list, so a new icon cannot slip through untested.
// A word matches at the start of a word, so "moistur" matches "moisturiser".
const ICON_WORDS: Record<IconName, readonly string[]> = {
  box: ['box', 'gift', 'crate', 'storage'],
  cart: ['cart', 'bundle', 'essentials', 'pantry', 'basket'],
  bag: ['bag', 'tote'],
  tag: ['tag', 'card', 'deal', 'voucher', 'sale', 'offer'],
  gift: ['gift', 'hamper', 'present'],
  shirt: ['shirt', 'tee', 'top', 'blouse'],
  dress: ['dress', 'gown', 'frock'],
  hanger: ['hanger', 'hook', 'rail'],
  // The stack is folded garments; knitwear is kept folded rather than hung.
  stack: ['stack', 'folded', 'knit'],
  bottle: ['bottle', 'serum', 'cleanser', 'lotion', 'toner', 'shampoo', 'wash', 'mist'],
  jar: ['jar', 'cream', 'balm', 'butter', 'mask', 'moistur', 'scrub'],
  lipstick: ['lipstick', 'lip', 'makeup', 'gloss'],
  droplet: ['drop', 'oil', 'essence', 'elixir'],
  leaf: ['leaf', 'botanical', 'herb', 'plant'],
  ball: ['ball', 'football', 'basketball', 'volleyball', 'netball'],
  shoe: ['shoe', 'running', 'trainer', 'sneaker', 'boot', 'cleat'],
  dumbbell: ['dumbbell', 'weight', 'strength', 'kettlebell', 'gym'],
  racket: ['racket', 'racquet', 'tennis', 'badminton', 'squash', 'padel'],
  trophy: ['trophy', 'trophies', 'award', 'medal', 'cup', 'prize'],
};

const fitsIcon = (text: string, icon: IconName): boolean =>
  ICON_WORDS[icon].some((w) => new RegExp(`\\b${w}`).test(text.toLowerCase()));

// Claims about the products themselves (how they are made, tested or certified).
// Template copy only prompts the owner to say such things.
const CLAIMS = /cruelty-free|\b(is|are) (natural|organic|vegan|hypoallergenic)|100%|certified|dermatolog|clinically|made with|plant extracts|non-toxic/i;

const PUBLIC_DIR = path.resolve(__dirname, '../../../public');
const onDisk = (src: string): boolean => fs.existsSync(path.join(PUBLIC_DIR, ...src.split('/').filter(Boolean)));

const BLOCK_TYPES: readonly ComponentType[] = ['HERO', 'PRODUCT_GRID', 'TEXT_BLOCK', 'CONTACT_FORM', 'IMAGE', 'BUTTON', 'DIVIDER', 'FEATURE_STRIP', 'FAQ', 'TESTIMONIALS', 'NOTICE_BANNER', 'GALLERY', 'FOOTER', 'PRODUCT_ROW', 'PROMO_RAIL', 'NEWSLETTER'];

const allIds = (d: StoreDraft): string[] => [
  ...blocksOf(d).flatMap((c) => [c.id, ...itemIds(c)]),
  ...d.pages.map((p) => p.id),
  ...(d.navigation?.links.map((l) => l.id) ?? []),
];

test('the default template is the marketplace', () => {
  expect(DEFAULT_TEMPLATE_ID).toBe('marketplace');
  expect(STORE_TEMPLATES.map((t) => t.id)).toEqual(['marketplace', 'retail', 'clothing', 'cosmetics', 'sports', 'blank']);
});

describe('marketplace', () => {
  const draft = template('marketplace').build(counter('id-'));

  test('passes validation, so it saves', () => {
    const result = validateContent({ layout: draft.components, pages: draft.pages, navigation: draft.navigation });
    expect(result).toEqual({ ok: true, layout: draft.components, pages: draft.pages, navigation: draft.navigation });
  });

  test('is unchanged by normalization', () => {
    expect(normalizeComponents(draft.components)).toEqual(draft.components);
    expect(normalizePages(draft.pages)).toEqual(draft.pages);
    expect(normalizeNavigation(draft.navigation)).toEqual(draft.navigation);
  });

  test('every block, page and link id is unique', () => {
    const ids = allIds(draft);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(HOME_PAGE_ID);
  });

  test('Home runs hero, departments, deals row, product grid, feature strip, newsletter and footer, all full width', () => {
    expect(draft.components.map((c) => c.type)).toEqual(['HERO', 'PROMO_RAIL', 'PRODUCT_ROW', 'PRODUCT_GRID', 'FEATURE_STRIP', 'NEWSLETTER', 'FOOTER']);
    for (const c of draft.components) expect(layoutOf(c).span).toBe(12);
    expect(draft.components.map((c) => c.position)).toEqual(draft.components.map((_, i) => i));
    const grids = draft.components.flatMap((c) => (c.type === 'PRODUCT_GRID' ? [c] : []));
    expect(grids).toHaveLength(1);
    expect(grids[0].props).toEqual({ heading: 'Featured products', showSearch: true, columns: 4 });
  });

  test('the hero shows the bundled Marketplace picture', () => {
    const [first] = draft.components;
    if (first.type !== 'HERO') throw new Error('unexpected template shape');
    expect(first.props.title).toBe('Everything you need, delivered');
    expect(first.props.imageUrl).toBe(STARTER_MEDIA.marketplace.hero);
  });

  test('the promo rail has four departments, each with its own picture, a readable colour and a link', () => {
    const rail = draft.components.find((c) => c.type === 'PROMO_RAIL');
    if (rail?.type !== 'PROMO_RAIL') throw new Error('missing promo rail');
    const { cards } = rail.props;
    expect(cards.map((c) => c.heading)).toEqual(['Everyday essentials', 'Bags & Accessories', 'Deals', 'Gifts']);
    expect(cards.map((c) => c.imageUrl)).toEqual([...STARTER_MEDIA.marketplace.promos]);
    for (const card of cards) {
      expect(card.subline.trim()).not.toBe('');
      expect(card.background).toMatch(/^#[0-9a-f]{6}$/);
      expect(card.link).not.toBeNull();
    }
  });

  test('the deals row lists up to 8 of all products with See all', () => {
    const row = draft.components.find((c) => c.type === 'PRODUCT_ROW');
    if (row?.type !== 'PRODUCT_ROW') throw new Error('missing product row');
    expect(row.props).toEqual({ heading: 'Deals of the day', source: 'all', productIds: [], limit: 8, showSeeAll: true, seeAllLabel: 'See all' });
  });

  test('the feature strip covers delivery, returns and secure payments without promising them', () => {
    const strip = draft.components.find((c) => c.type === 'FEATURE_STRIP');
    if (strip?.type !== 'FEATURE_STRIP') throw new Error('missing feature strip');
    expect(strip.props.items.map((i) => i.icon)).toEqual(['truck', 'rotate-ccw', 'shield-check']);
    expect(strip.props.items.map((i) => i.title)).toEqual(['Fast delivery', 'Easy returns', 'Secure payments on Stellar']);
    expect(JSON.stringify(strip.props)).not.toMatch(/guarantee|free|within \d|\d+ days/i);
  });

  test('the footer carries the brand and links to Home, Deals and Contact', () => {
    const footer = draft.components.find((c) => c.type === 'FOOTER');
    if (footer?.type !== 'FOOTER') throw new Error('missing footer');
    expect(footer.props.copyright).toContain('My Store');
    const links = footer.props.columns.flatMap((col) => col.links.map((l) => l.label));
    expect(links).toEqual(expect.arrayContaining(['Home', 'Deals', 'Contact']));
  });

  test('it has 8 sample products, all named "Sample: ..." with XLM prices above 0 and its own pictures', () => {
    const { sampleProducts } = template('marketplace');
    expect(sampleProducts).toHaveLength(8);
    expect(sampleProducts.map((p) => p.imageUrl)).toEqual([...STARTER_MEDIA.marketplace.products]);
  });

  test('the hero button goes to the Deals page', () => {
    const [first] = draft.components;
    const deals = draft.pages.find((p) => p.title === 'Deals');
    if (first.type !== 'HERO' || !deals) throw new Error('unexpected template shape');
    expect(first.props.buttonLabel).toBe('Shop deals');
    expect(first.props.buttonLink).toEqual({ kind: 'page', pageId: deals.id });
  });

  test('has exactly the Deals and Contact pages with their blocks', () => {
    expect(draft.pages.map((p) => [p.title, p.slug])).toEqual([
      ['Deals', 'deals'],
      ['Contact', 'contact'],
    ]);
    const [deals, contact] = draft.pages;
    expect(deals.components.map((c) => c.type)).toEqual(['HERO', 'PRODUCT_GRID']);
    const dealsGrid = deals.components[1];
    expect(dealsGrid.type === 'PRODUCT_GRID' && dealsGrid.props.columns).toBe(4);
    expect(contact.components.map((c) => c.type)).toEqual(['CONTACT_FORM']);
  });

  test('the Deals page promises no sale or limited-time prices', () => {
    const text = JSON.stringify(draft.pages[0].components);
    expect(text).not.toMatch(/sale|limited|discount|% off/i);
  });

  test('the marketplace template uses the header navigation style', () => {
    expect(draft.navigation?.style).toBe('header');
  });

  test('a navigation bar links Home, Deals and Contact, each to a real page', () => {
    const nav = draft.navigation;
    if (!nav) throw new Error('missing navigation');
    expect(nav.brand).toBe('My Store');
    expect(nav.links.map((l) => l.label)).toEqual(['Home', 'Deals', 'Contact']);
    const pageIds = [HOME_PAGE_ID, ...draft.pages.map((p) => p.id)];
    for (const l of nav.links) {
      expect(l.target.kind).toBe('page');
      if (l.target.kind === 'page') expect(pageIds).toContain(l.target.pageId);
    }
    expect(nav.links[0].target).toEqual({ kind: 'page', pageId: HOME_PAGE_ID });
  });

  test('two builds with different id generators differ only in their ids', () => {
    const a = template('marketplace').build(counter('first_'));
    const b = template('marketplace').build(counter('second_'));
    const idsA = allIds(a);
    const idsB = allIds(b);
    expect(idsA.some((id) => idsB.includes(id))).toBe(false);
    expect(JSON.stringify(a).split('first_').join('ID')).toBe(JSON.stringify(b).split('second_').join('ID'));
  });

  test('theme is near-black on light grey with a navy primary, in Inter, and readable', () => {
    const { theme } = draft;
    expect(theme.fontFamily).toBe('Inter');
    expect(contrastRatio(theme.textColor, theme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(theme).not.toEqual(DEFAULT_THEME);
  });
});

// Retail, Clothing, Cosmetics and Sports share one page plan: Home, then Shop,
// About and Contact, and a header linking all four. They differ in their Home and theme.
describe.each([
  ['retail', 'general', ['HERO', 'PROMO_RAIL', 'PRODUCT_ROW', 'FEATURE_STRIP', 'NEWSLETTER', 'FOOTER']],
  ['clothing', 'fashion', ['HERO', 'PROMO_RAIL', 'PRODUCT_ROW', 'GALLERY', 'TESTIMONIALS', 'NEWSLETTER', 'FOOTER']],
  ['cosmetics', 'beauty', ['HERO', 'PROMO_RAIL', 'PRODUCT_ROW', 'FEATURE_STRIP', 'TESTIMONIALS', 'FAQ', 'NEWSLETTER', 'FOOTER']],
  ['sports', 'sports', ['HERO', 'NOTICE_BANNER', 'PROMO_RAIL', 'PRODUCT_ROW', 'FEATURE_STRIP', 'NEWSLETTER', 'FOOTER']],
] as const)('%s', (id, category, homeTypes) => {
  const t = template(id);
  const draft = t.build(counter(`${id}-`));

  test('has its category, its own thumbnail and 8 samples on its own pictures', () => {
    expect(t.category).toBe(category);
    expect(t.thumbnail).toBe(STARTER_MEDIA[id].thumb);
    expect(t.sampleProducts).toHaveLength(8);
    expect(t.sampleProducts.map((p) => p.imageUrl)).toEqual([...STARTER_MEDIA[id].products]);
  });

  test('has the Shop, About and Contact pages', () => {
    expect(draft.pages.map((p) => p.slug)).toEqual(['shop', 'about', 'contact']);
    expect(draft.pages.map((p) => p.title)).toEqual(['Shop', 'About', 'Contact']);
    const [, about, contact] = draft.pages;
    expect(about.components.map((c) => c.type)).toContain('TEXT_BLOCK');
    expect(contact.components.map((c) => c.type)).toEqual(['CONTACT_FORM']);
  });

  test('a Shop page exists with a product grid with search', () => {
    const shop = draft.pages.find((p) => p.slug === 'shop');
    const grid = shop?.components.find((c) => c.type === 'PRODUCT_GRID');
    if (grid?.type !== 'PRODUCT_GRID') throw new Error('missing shop grid');
    expect(grid.props.showSearch).toBe(true);
  });

  test('Home runs its blocks in order, all full width', () => {
    expect(draft.components.map((c) => c.type)).toEqual(homeTypes);
    for (const c of draft.components) expect(layoutOf(c).span).toBe(12);
    expect(draft.components.map((c) => c.position)).toEqual(draft.components.map((_, i) => i));
  });

  test('the hero shows its bundled picture and a button to the Shop page', () => {
    const [first] = draft.components;
    const shop = draft.pages.find((p) => p.slug === 'shop');
    if (first.type !== 'HERO' || !shop) throw new Error('unexpected template shape');
    expect(first.props.imageUrl).toBe(STARTER_MEDIA[id].hero);
    expect(first.props.buttonLabel.trim()).not.toBe('');
    expect(first.props.buttonLink).toEqual({ kind: 'page', pageId: shop.id });
  });

  test('the promo rail has four cards on its own promo pictures, each with a subline and a link', () => {
    const rail = draft.components.find((c) => c.type === 'PROMO_RAIL');
    if (rail?.type !== 'PROMO_RAIL') throw new Error('missing promo rail');
    expect(rail.props.cards.map((c) => c.imageUrl)).toEqual([...STARTER_MEDIA[id].promos]);
    for (const card of rail.props.cards) {
      expect(card.subline.trim()).not.toBe('');
      expect(card.link).not.toBeNull();
    }
  });

  test('the header links Home, Shop, About and Contact under My Store', () => {
    const nav = draft.navigation;
    if (!nav) throw new Error('missing navigation');
    expect(nav.style).toBe('header');
    expect(nav.brand).toBe('My Store');
    expect(nav.links.map((l) => l.label)).toEqual(['Home', 'Shop', 'About', 'Contact']);
    expect(nav.links.map((l) => l.target)).toEqual([
      { kind: 'page', pageId: HOME_PAGE_ID },
      ...draft.pages.map((p) => ({ kind: 'page', pageId: p.id })),
    ]);
  });

  test('its theme differs from the default, and body and button text read at 4.5:1', () => {
    const { theme } = draft;
    expect(theme).not.toEqual(DEFAULT_THEME);
    expect(contrastRatio(theme.textColor, theme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(readableTextOn(theme.primaryColor), theme.primaryColor)).toBeGreaterThanOrEqual(4.5);
  });

  test('placeholder copy describes rather than promises', () => {
    expect(JSON.stringify(draft)).not.toMatch(/guarantee|free (delivery|shipping|returns)|within \d|\d+ days|% off/i);
  });
});

test('Retail is a clear sans-serif theme with one teal accent', () => {
  const { theme } = template('retail').build(counter('r-'));
  expect(theme).toEqual({ primaryColor: '#0f766e', backgroundColor: '#f8fafc', textColor: '#0f172a', fontFamily: 'Inter' });
});

test('Clothing is dark text on a warm light page with a terracotta accent', () => {
  const { theme } = template('clothing').build(counter('c-'));
  expect(theme).toEqual({ primaryColor: '#9a3412', backgroundColor: '#fffbeb', textColor: '#292524', fontFamily: 'Montserrat' });
});

test('Cosmetics is plum text on a soft pink page with a rose accent', () => {
  const { theme } = template('cosmetics').build(counter('k-'));
  expect(theme).toEqual({ primaryColor: '#be185d', backgroundColor: '#fdf2f8', textColor: '#3b0d24', fontFamily: 'Montserrat' });
});

test('Sports is a light page with a bold blue accent', () => {
  const { theme } = template('sports').build(counter('s-'));
  expect(theme).toEqual({ primaryColor: '#1d4ed8', backgroundColor: '#f8fafc', textColor: '#0f172a', fontFamily: 'Roboto' });
});

test('the Cosmetics Home has a feature strip of owner prompts, placeholder quotes and three FAQ questions', () => {
  const draft = template('cosmetics').build(counter('k-'));
  const strip = draft.components.find((c) => c.type === 'FEATURE_STRIP');
  if (strip?.type !== 'FEATURE_STRIP') throw new Error('missing feature strip');
  expect(strip.props.items.map((i) => i.title)).toEqual(['Testing', 'Ingredients', 'Shipping']);
  const row = draft.components.find((c) => c.type === 'PRODUCT_ROW');
  expect(row?.type === 'PRODUCT_ROW' && row.props.heading).toBe('Bestsellers');
  const quotes = draft.components.find((c) => c.type === 'TESTIMONIALS');
  if (quotes?.type !== 'TESTIMONIALS') throw new Error('missing testimonials');
  expect(quotes.props.items.length).toBeGreaterThanOrEqual(2);
  const faq = draft.components.find((c) => c.type === 'FAQ');
  if (faq?.type !== 'FAQ') throw new Error('missing faq');
  expect(faq.props.items).toHaveLength(3);
  for (const item of faq.props.items) {
    expect(item.question.trim()).not.toBe('');
    expect(item.answer.trim()).not.toBe('');
  }
});

test('the Sports Home has a sale notice for the owner to fill in, Shop by sport and Best sellers', () => {
  const draft = template('sports').build(counter('s-'));
  const banner = draft.components.find((c) => c.type === 'NOTICE_BANNER');
  if (banner?.type !== 'NOTICE_BANNER') throw new Error('missing notice banner');
  expect(banner.props.tone).toBe('promo');
  expect(banner.props.text).toMatch(/sale/i);
  expect(banner.props.text).not.toMatch(/\d/);
  const shop = draft.pages.find((p) => p.slug === 'shop');
  expect(banner.props.link).toEqual({ kind: 'page', pageId: shop?.id });
  const rail = draft.components.find((c) => c.type === 'PROMO_RAIL');
  expect(rail?.type === 'PROMO_RAIL' && rail.props.heading).toBe('Shop by sport');
  const row = draft.components.find((c) => c.type === 'PRODUCT_ROW');
  expect(row?.type === 'PRODUCT_ROW' && row.props.heading).toBe('Best sellers');
});

test('the Clothing lookbook shows its four promo pictures, each described', () => {
  const draft = template('clothing').build(counter('c-'));
  const gallery = draft.components.find((c) => c.type === 'GALLERY');
  if (gallery?.type !== 'GALLERY') throw new Error('missing gallery');
  expect(gallery.props.images.map((i) => i.imageUrl)).toEqual([...STARTER_MEDIA.clothing.promos]);
  for (const img of gallery.props.images) expect(img.alt.trim()).not.toBe('');
  const quotes = draft.components.find((c) => c.type === 'TESTIMONIALS');
  if (quotes?.type !== 'TESTIMONIALS') throw new Error('missing testimonials');
  expect(quotes.props.items.length).toBeGreaterThanOrEqual(2);
});

test('the blank template builds an empty store with the default theme', () => {
  const draft = template('blank').build(counter('id-'));
  expect(draft).toEqual({ components: [], pages: [], navigation: null, theme: DEFAULT_THEME });
});

test('every template has a name and a description', () => {
  for (const t of STORE_TEMPLATES) {
    expect(t.name.trim()).not.toBe('');
    expect(t.description.trim()).not.toBe('');
  }
});

test('STORE_TEMPLATES ids are unique and DEFAULT_TEMPLATE_ID exists', () => {
  const ids = STORE_TEMPLATES.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain(DEFAULT_TEMPLATE_ID);
});

test('every template has a category or none, a bundled thumbnail or none, and a sample list', () => {
  for (const t of STORE_TEMPLATES) {
    expect([null, 'general', 'fashion', 'beauty', 'sports']).toContain(t.category);
    if (t.thumbnail !== null) expect(isBundledMediaPath(t.thumbnail)).toBe(true);
    expect(Array.isArray(t.sampleProducts)).toBe(true);
  }
});

test('Marketplace is General with its bundled thumbnail; Blank has no category, thumbnail or samples', () => {
  const marketplace = template('marketplace');
  expect(marketplace.category).toBe('general');
  expect(marketplace.thumbnail).toBe(STARTER_MEDIA.marketplace.thumb);
  const blank = template('blank');
  expect(blank.category).toBeNull();
  expect(blank.thumbnail).toBeNull();
  expect(blank.sampleProducts).toEqual([]);
});

test('isSampleProduct is true for "Sample: Shirt" only', () => {
  expect(SAMPLE_PREFIX).toBe('Sample: ');
  expect(isSampleProduct({ name: 'Sample: Shirt' })).toBe(true);
  for (const name of ['sample: x', 'Sampler', 'My Sample: x', '', 'Sample:x', ' Sample: x']) {
    expect(isSampleProduct({ name })).toBe(false);
  }
});

// Every template, so later templates inherit these checks.
describe.each(STORE_TEMPLATES.map((t) => [t.id, t] as const))('template %s', (_id, t) => {
  const draft = t.build(counter(`${t.id}-`));

  test('its draft passes validation, Home and every page', () => {
    const result = validateContent({ layout: draft.components, pages: draft.pages, navigation: draft.navigation });
    expect(result).toEqual({ ok: true, layout: draft.components, pages: draft.pages, navigation: draft.navigation });
    for (const p of draft.pages) expect(validateContent({ layout: p.components })).toEqual({ ok: true, layout: p.components });
  });

  test('two builds share no block, page, link or item id', () => {
    const a = allIds(t.build(counter('a_')));
    const b = allIds(t.build(counter('b_')));
    expect(new Set(a).size).toBe(a.length);
    expect(a.some((id) => b.includes(id))).toBe(false);
  });

  test('its copy and samples make no product claim the owner would have to verify', () => {
    const text = JSON.stringify([draft, t.sampleProducts]);
    expect(text).not.toMatch(CLAIMS);
  });

  test('Home never puts a feature strip before a block with its own heading', () => {
    // A feature strip's items are h3s; the hero's title is the h1, so an h2 must come between.
    const firstStrip = draft.components.findIndex((c) => c.type === 'FEATURE_STRIP');
    if (firstStrip === -1) return;
    const before = draft.components.slice(0, firstStrip).map((c) => c.type);
    expect(before.some((type) => !['HERO', 'NOTICE_BANNER', 'BUTTON', 'DIVIDER', 'IMAGE'].includes(type))).toBe(true);
  });

  test('uses only existing block types', () => {
    for (const c of blocksOf(draft)) expect(BLOCK_TYPES).toContain(c.type);
  });

  test('every link to a page goes to Home or a page that exists', () => {
    const pageIds = [HOME_PAGE_ID, ...draft.pages.map((p) => p.id)];
    for (const l of linksOf(draft)) if (l.kind === 'page') expect(pageIds).toContain(l.pageId);
  });

  test('every picture is a bundled starter picture that exists on disk', () => {
    const media = t.id === 'blank' ? [] : Object.values(STARTER_MEDIA[t.id]).flat();
    for (const src of imagesOf(draft)) {
      expect(isBundledMediaPath(src)).toBe(true);
      expect(media).toContain(src);
      expect(onDisk(src)).toBe(true);
    }
  });

  test('text is readable: theme text on its background and every promo card at 4.5:1', () => {
    expect(contrastRatio(draft.theme.textColor, draft.theme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    for (const c of blocksOf(draft)) {
      if (c.type !== 'PROMO_RAIL') continue;
      for (const card of c.props.cards) {
        if (card.background) expect(contrastRatio(readableTextOn(card.background), card.background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('its thumbnail, when it has one, exists on disk', () => {
    if (t.thumbnail !== null) expect(onDisk(t.thumbnail)).toBe(true);
  });

  if (t.sampleProducts.length > 0) {
    test('has exactly 8 sample products with unique names, each one the products API accepts', () => {
      expect(t.sampleProducts).toHaveLength(8);
      const names = t.sampleProducts.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
      for (const p of t.sampleProducts) {
        expect(p.name.startsWith(SAMPLE_PREFIX)).toBe(true);
        expect(p.name.slice(SAMPLE_PREFIX.length).trim()).not.toBe('');
        expect(typeof p.description).toBe('string');
        expect((p.description ?? '').trim()).not.toBe('');
        expect(p.description).toMatch(/\bsample\b/i);
        expect(Number.isFinite(p.priceAmount) && p.priceAmount > 0).toBe(true);
        expect(p.priceAssetCode).toBe('XLM');
        expect(Number.isInteger(p.inventory) && p.inventory >= 0).toBe(true);
        expect(Number.isInteger(p.lowStockThreshold) && p.lowStockThreshold >= 0).toBe(true);
        if (p.imageUrl === null) throw new Error(`${p.name} has no picture`);
        expect(isBundledMediaPath(p.imageUrl)).toBe(true);
        expect(onDisk(p.imageUrl)).toBe(true);
      }
    });

    test('each sample name fits the icon on its picture', () => {
      if (t.id === 'blank') throw new Error('Blank has no media');
      const id = t.id;
      t.sampleProducts.forEach((p, k) => {
        expect(p.imageUrl).toBe(STARTER_MEDIA[id].products[k]);
        const icon = productIcon(id, k);
        expect({ name: p.name, icon, fits: fitsIcon(p.name, icon) }).toEqual({ name: p.name, icon, fits: true });
      });
    });
  }

  if (t.id !== 'blank') {
    const id = t.id;
    test('each Home promo card heading fits the icon on its picture', () => {
      const rail = draft.components.find((c) => c.type === 'PROMO_RAIL');
      if (rail?.type !== 'PROMO_RAIL') throw new Error('missing promo rail');
      rail.props.cards.forEach((card, k) => {
        expect(card.imageUrl).toBe(STARTER_MEDIA[id].promos[k]);
        const icon = promoIcon(id, k);
        expect({ heading: card.heading, icon, fits: fitsIcon(card.heading, icon) }).toEqual({ heading: card.heading, icon, fits: true });
      });
    });
  }
});

test('the templates with sample products are the ones with a category and a thumbnail', () => {
  for (const t of STORE_TEMPLATES) {
    if (t.sampleProducts.length === 0) continue;
    expect(t.category).not.toBeNull();
    expect(t.thumbnail).not.toBeNull();
  }
});
