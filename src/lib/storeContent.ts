import {
  BlockLayout,
  ComponentType,
  ButtonAlign,
  ButtonSize,
  ButtonStyle,
  DividerHeight,
  DividerKind,
  FaqItem,
  FeatureIcon,
  FooterColumn,
  FooterLink,
  FooterProps,
  HeroContent,
  HeroSlide,
  GalleryColumns,
  GalleryImage,
  FeatureItem,
  TestimonialItem,
  GridColumns,
  ImageAspect,
  LinkTarget,
  NewsletterProps,
  NoticeTone,
  ProductRowProps,
  PromoCard,
  RowSource,
  NavLink,
  StoreComponent,
  StoreDraft,
  StoreNavigation,
  StorePage,
} from '@/types/store';

import { normalizeCollection } from '@/lib/productCollections';
import { CORNERS, DEFAULT_LAYOUT, HEX_COLOR, MIN_HEIGHTS, PADDINGS, SPANS, isDefaultLayout } from '@/lib/blockLayout';

export const HOME_PAGE_ID = 'home';

// Addresses a new page can never take: the owner preview and the shopper cart, checkout, order and order list pages.
const RESERVED_SLUGS = ['preview', 'cart', 'checkout', 'order', 'orders'];
export const MAX_PAGES = 20;
export const MAX_BLOCKS = 100;
export const MAX_LINKS = 12;
export const MAX_LABEL = 40;
// Address segment of the product listing / search results page, and the longest search a shopper can submit.
export const LISTING_SLUG = 'products';
export const MAX_QUERY = 100;
// Slugs a NEW page never gets, so it can't hide the results page. Unlike
// RESERVED_SLUGS this is not enforced on stored pages: an existing page that
// already has the slug stays valid and wins over the results page.
const AVOID_SLUGS = [LISTING_SLUG];
export const MAX_TITLE = 120;
export const MAX_SUBTITLE = 240;
export const MAX_CONTENT = 5000;
export const MAX_URL = 2048;
export const MAX_ALT = 200;
export const MAX_CAPTION = 200;
export const MAX_FEATURES = 6;
export const MAX_FEATURE_TEXT = 160;
export const MAX_FAQ = 12;
export const MAX_ANSWER = 1000;
export const MAX_TESTIMONIALS = 6;
export const MAX_QUOTE = 400;
export const MAX_GALLERY = 12;
export const MAX_FOOTER_COLUMNS = 4;
export const MAX_FOOTER_LINKS = 6;
export const MAX_HERO_SLIDES = 4;
export const MAX_ROW_LIMIT = 12;
export const MAX_PICKED = 24;
export const MAX_PRODUCT_ID = 64;
export const MAX_PROMO_CARDS = 8;

export const NEWSLETTER_DEFAULTS: Readonly<NewsletterProps> = {
  heading: 'Stay in the loop',
  intro: 'Get news about new products and offers.',
  buttonLabel: 'Subscribe',
  successMessage: 'Thanks for subscribing!',
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const BLOCK_TYPES: ComponentType[] = ['HERO', 'PRODUCT_GRID', 'TEXT_BLOCK', 'CONTACT_FORM', 'IMAGE', 'BUTTON', 'DIVIDER', 'FEATURE_STRIP', 'FAQ', 'TESTIMONIALS', 'NOTICE_BANNER', 'GALLERY', 'FOOTER', 'PRODUCT_ROW', 'PROMO_RAIL', 'NEWSLETTER'];
const isBlockType = (v: unknown): v is ComponentType => BLOCK_TYPES.includes(v as ComponentType);

export const GRID_COLUMNS: readonly GridColumns[] = [2, 3, 4, 5];
export const isGridColumns = (v: unknown): v is GridColumns => GRID_COLUMNS.some((c) => c === v);

export const IMAGE_ASPECTS: readonly ImageAspect[] = ['auto', '1:1', '4:3', '16:9'];
export const isImageAspect = (v: unknown): v is ImageAspect => IMAGE_ASPECTS.some((a) => a === v);

export const BUTTON_STYLES: readonly ButtonStyle[] = ['solid', 'outline'];
export const isButtonStyle = (v: unknown): v is ButtonStyle => BUTTON_STYLES.some((s) => s === v);
export const BUTTON_SIZES: readonly ButtonSize[] = ['sm', 'md', 'lg'];
export const isButtonSize = (v: unknown): v is ButtonSize => BUTTON_SIZES.some((s) => s === v);
export const BUTTON_ALIGNS: readonly ButtonAlign[] = ['left', 'center', 'right'];
export const isButtonAlign = (v: unknown): v is ButtonAlign => BUTTON_ALIGNS.some((a) => a === v);

export const NOTICE_TONES: readonly NoticeTone[] = ['info', 'promo', 'alert'];
export const isNoticeTone = (v: unknown): v is NoticeTone => NOTICE_TONES.some((t) => t === v);
// Fixed pairs, each at least 4.5:1 (a unit test checks it); they ignore the store theme on purpose.
export const NOTICE_TONE_COLORS: Record<NoticeTone, { background: string; text: string }> = {
  info: { background: '#e0f2fe', text: '#0c4a6e' },
  promo: { background: '#fef3c7', text: '#78350f' },
  alert: { background: '#fee2e2', text: '#7f1d1d' },
};
const NOTICE_DEFAULT_TEXT = 'Free delivery on orders over 50 XLM';

export const DIVIDER_KINDS: readonly DividerKind[] = ['line', 'space'];
export const isDividerKind = (v: unknown): v is DividerKind => DIVIDER_KINDS.some((k) => k === v);
export const DIVIDER_HEIGHTS: readonly DividerHeight[] = ['sm', 'md', 'lg'];
export const isDividerHeight = (v: unknown): v is DividerHeight => DIVIDER_HEIGHTS.some((h) => h === v);

export const GALLERY_COLUMNS: readonly GalleryColumns[] = [2, 3, 4];
export const isGalleryColumns = (v: unknown): v is GalleryColumns => GALLERY_COLUMNS.some((c) => c === v);

export const ROW_SOURCES: readonly RowSource[] = ['all', 'picked'];
export const isRowSource = (v: unknown): v is RowSource => ROW_SOURCES.some((s) => s === v);
export const ROW_LIMITS: readonly number[] = Array.from({ length: MAX_ROW_LIMIT }, (_, i) => i + 1);
const ROW_DEFAULTS: ProductRowProps = { heading: 'Featured products', source: 'all', productIds: [], limit: 8, showSeeAll: true, seeAllLabel: 'See all' };
// Strings of 1 to 64 characters, each once, in their order; anything else is dropped.
const normalizeProductIds = (raw: unknown): string[] =>
  Array.isArray(raw) ? Array.from(new Set(raw.filter((v): v is string => typeof v === 'string' && v !== '' && v.length <= MAX_PRODUCT_ID))) : [];
const normalizeRowLimit = (raw: unknown): number =>
  typeof raw === 'number' && Number.isFinite(raw) ? Math.min(MAX_ROW_LIMIT, Math.max(1, Math.round(raw))) : ROW_DEFAULTS.limit;

export const FEATURE_ICONS: readonly FeatureIcon[] = ['truck', 'rotate-ccw', 'shield-check', 'headset', 'gift', 'leaf', 'star', 'tag'];
export const isFeatureIcon = (v: unknown): v is FeatureIcon => FEATURE_ICONS.some((i) => i === v);

// Items are kept only when they carry a string id; fields the type does not name are dropped.
function normalizeItems<T extends { id: string }>(raw: unknown, make: (id: string, p: Obj) => T): T[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => (isObj(r) && typeof r.id === 'string' && r.id !== '' ? [make(r.id, r)] : []));
}
const featureItem = (id: string, p: Obj): FeatureItem => ({ id, icon: isFeatureIcon(p.icon) ? p.icon : 'star', title: str(p.title), text: str(p.text) });
const faqItem = (id: string, p: Obj): FaqItem => ({ id, question: str(p.question), answer: str(p.answer) });
const galleryImage = (id: string, p: Obj): GalleryImage => ({ id, imageUrl: str(p.imageUrl), alt: str(p.alt) });
// A link whose target is missing or malformed is dropped: it is never redirected somewhere else.
const footerLinks = (raw: unknown): FooterLink[] =>
  normalizeItems(raw, (id, p) => ({ id, label: str(p.label), target: normalizeLink(p.target) })).flatMap((l) => (l.target ? [{ ...l, target: l.target }] : []));
const footerColumn = (id: string, p: Obj): FooterColumn => ({ id, heading: str(p.heading), links: footerLinks(p.links) });
const promoCard = (id: string, p: Obj): PromoCard => ({
  id,
  heading: str(p.heading),
  subline: str(p.subline),
  imageUrl: str(p.imageUrl),
  finePrint: str(p.finePrint),
  background: typeof p.background === 'string' && HEX_COLOR.test(p.background) ? p.background.toLowerCase() : null,
  link: normalizeLink(p.link),
});
const testimonialItem = (id: string, p: Obj): TestimonialItem => ({ id, quote: str(p.quote), name: str(p.name), place: str(p.place) });

// Draft IDs are local identifiers. The fallback also works on HTTP development hosts.
const newItemId = (): string =>
  typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export { newItemId as newDraftId };

export function createComponent(type: ComponentType, id: string, position: number): StoreComponent {
  switch (type) {
    case 'HERO':
      return { id, position, type, props: { title: 'New Hero Title', subtitle: '', buttonLabel: '', buttonLink: null, align: 'center' } };
    case 'TEXT_BLOCK':
      return { id, position, type, props: { heading: '', content: 'Edit this text...' } };
    case 'PRODUCT_GRID':
      return { id, position, type, props: { heading: '', showSearch: true } };
    case 'CONTACT_FORM':
      return { id, position, type, props: { heading: 'Contact Us', intro: '' } };
    case 'NEWSLETTER':
      return { id, position, type, props: { ...NEWSLETTER_DEFAULTS } };
    case 'IMAGE':
      return { id, position, type, props: { imageUrl: '', alt: '', caption: '', aspect: 'auto' } };
    case 'BUTTON':
      return { id, position, type, props: { label: 'Shop now', link: null, style: 'solid', size: 'md', align: 'center' } };
    case 'DIVIDER':
      return { id, position, type, props: { kind: 'line', height: 'md' } };
    case 'NOTICE_BANNER':
      return { id, position, type, props: { text: NOTICE_DEFAULT_TEXT, link: null, linkLabel: '', tone: 'promo', dismissible: true } };
    case 'FEATURE_STRIP':
      return {
        id,
        position,
        type,
        props: {
          items: [
            { id: newItemId(), icon: 'truck', title: 'Fast delivery', text: 'Orders ship quickly and arrive on time.' },
            { id: newItemId(), icon: 'rotate-ccw', title: 'Easy returns', text: 'Changed your mind? Send it back.' },
            { id: newItemId(), icon: 'shield-check', title: 'Secure payments', text: 'Every payment is protected.' },
          ],
        },
      };
    case 'FAQ':
      return {
        id,
        position,
        type,
        props: {
          heading: 'Frequently asked questions',
          items: [
            { id: newItemId(), question: 'How long does delivery take?', answer: 'Most orders arrive within a few days.' },
            { id: newItemId(), question: 'Can I return an item?', answer: 'Yes, within 30 days of delivery.' },
          ],
        },
      };
    case 'GALLERY':
      return { id, position, type, props: { heading: '', images: [], columns: 3 } };
    case 'PRODUCT_ROW':
      return { id, position, type, props: { ...ROW_DEFAULTS, productIds: [] } };
    case 'PROMO_RAIL':
      return {
        id,
        position,
        type,
        props: {
          heading: '',
          cards: [
            { id: newItemId(), heading: 'New arrivals', subline: 'Fresh picks for the season', imageUrl: '', finePrint: '', background: '#e0f2fe', link: null },
            { id: newItemId(), heading: 'Home essentials', subline: 'Everyday things, made well', imageUrl: '', finePrint: '', background: '#fef3c7', link: null },
            { id: newItemId(), heading: 'Gift ideas', subline: 'Something for everyone', imageUrl: '', finePrint: '', background: '#dcfce7', link: null },
          ],
        },
      };
    case 'FOOTER':
      return {
        id,
        position,
        type,
        props: {
          columns: [
            { id: newItemId(), heading: 'Shop', links: [{ id: newItemId(), label: 'Home', target: { kind: 'page', pageId: HOME_PAGE_ID } }] },
            { id: newItemId(), heading: 'Help', links: [{ id: newItemId(), label: 'Back to the shop', target: { kind: 'page', pageId: HOME_PAGE_ID } }] },
          ],
          copyright: '',
          backToTop: true,
        },
      };
    case 'TESTIMONIALS':
      return {
        id,
        position,
        type,
        props: {
          heading: 'What customers say',
          items: [
            { id: newItemId(), quote: 'Quick delivery and lovely quality.', name: 'Alex', place: 'Lisbon' },
            { id: newItemId(), quote: 'Everything I ordered was just as described.', name: 'Sam', place: 'Toronto' },
          ],
        },
      };
  }
}

function normalizeLink(raw: unknown): LinkTarget | null {
  if (!isObj(raw)) return null;
  if (raw.kind === 'page' && typeof raw.pageId === 'string') return { kind: 'page', pageId: raw.pageId };
  if (raw.kind === 'url' && typeof raw.href === 'string') return { kind: 'url', href: raw.href };
  return null;
}

function pick<T>(allowed: readonly T[], v: unknown, fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function normalizeLayout(raw: unknown): BlockLayout | undefined {
  if (!isObj(raw)) return undefined;
  const layout: BlockLayout = {
    span: pick(SPANS, raw.span, DEFAULT_LAYOUT.span),
    minHeight: pick(MIN_HEIGHTS, raw.minHeight, DEFAULT_LAYOUT.minHeight),
    padding: pick(PADDINGS, raw.padding, DEFAULT_LAYOUT.padding),
    background: typeof raw.background === 'string' && HEX_COLOR.test(raw.background) ? raw.background.toLowerCase() : null,
    corners: pick(CORNERS, raw.corners, DEFAULT_LAYOUT.corners),
  };
  return isDefaultLayout(layout) ? undefined : layout;
}

// The first invalid layout value, or null when the layout is absent or valid.
function layoutError(raw: unknown): string | null {
  if (raw === undefined) return null;
  if (!isObj(raw)) return 'has an invalid layout';
  if (raw.span !== undefined && !SPANS.includes(raw.span as BlockLayout['span'])) return 'has an invalid layout width';
  if (raw.minHeight !== undefined && !MIN_HEIGHTS.includes(raw.minHeight as BlockLayout['minHeight'])) return 'has an invalid layout height';
  if (raw.padding !== undefined && !PADDINGS.includes(raw.padding as BlockLayout['padding'])) return 'has an invalid layout padding';
  if (raw.corners !== undefined && !CORNERS.includes(raw.corners as BlockLayout['corners'])) return 'has an invalid layout corner style';
  if (raw.background !== undefined && raw.background !== null && !(typeof raw.background === 'string' && HEX_COLOR.test(raw.background)))
    return 'has an invalid layout background colour';
  return null;
}

// Wraps normalizeBase so every block type gets its layout handled in one place.
function normalizeComponent(raw: unknown, index: number): StoreComponent | null {
  const c = normalizeBase(raw, index);
  if (!c) return null;
  const layout = isObj(raw) ? normalizeLayout(raw.layout) : undefined;
  return layout ? { ...c, layout } : c;
}

function normalizeHero(p: Obj): HeroContent {
  return {
    title: str(p.title),
    subtitle: str(p.subtitle),
    buttonLabel: str(p.buttonLabel),
    buttonLink: normalizeLink(p.buttonLink),
    ...(typeof p.imageUrl === 'string' && p.imageUrl !== '' ? { imageUrl: p.imageUrl } : {}),
  };
}

function heroSlide(id: string, p: Obj): HeroSlide {
  return { id, ...normalizeHero(p) };
}

function footerProps(p: Obj): FooterProps {
  return {
    columns: normalizeItems(p.columns, footerColumn),
    copyright: str(p.copyright),
    backToTop: typeof p.backToTop === 'boolean' ? p.backToTop : true,
  };
}

export function normalizeSharedFooter(raw: unknown): FooterProps | null {
  return isObj(raw) ? footerProps(raw) : null;
}

function normalizeBase(raw: unknown, index: number): StoreComponent | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !isBlockType(raw.type)) return null;
  const id = raw.id;
  const position = typeof raw.position === 'number' ? raw.position : index;
  const p = isObj(raw.props) ? raw.props : {};
  switch (raw.type) {
    case 'HERO':
      return {
        id,
        position,
        type: 'HERO',
        props: {
          ...normalizeHero(p),
          align: p.align === 'left' ? 'left' : 'center',
          ...(Array.isArray(p.slides) ? { slides: normalizeItems(p.slides, heroSlide) } : {}),
        },
      };
    case 'TEXT_BLOCK':
      return { id, position, type: 'TEXT_BLOCK', props: { heading: str(p.heading), content: str(p.content) } };
    case 'PRODUCT_GRID':
      return {
        id,
        position,
        type: 'PRODUCT_GRID',
        props: {
          heading: str(p.heading),
          showSearch: typeof p.showSearch === 'boolean' ? p.showSearch : true,
          // Kept only when allowed; a missing or invalid count is left out, never defaulted.
          ...(isGridColumns(p.columns) ? { columns: p.columns } : {}),
          ...normalizeCollection(p),
        },
      };
    case 'CONTACT_FORM':
      return { id, position, type: 'CONTACT_FORM', props: { heading: typeof p.heading === 'string' ? p.heading : 'Contact Us', intro: str(p.intro) } };
    case 'IMAGE':
      return {
        id,
        position,
        type: 'IMAGE',
        props: { imageUrl: str(p.imageUrl), alt: str(p.alt), caption: str(p.caption), aspect: isImageAspect(p.aspect) ? p.aspect : 'auto' },
      };
    case 'BUTTON':
      return {
        id,
        position,
        type: 'BUTTON',
        props: {
          label: typeof p.label === 'string' ? p.label : 'Shop now',
          link: normalizeLink(p.link),
          style: isButtonStyle(p.style) ? p.style : 'solid',
          size: isButtonSize(p.size) ? p.size : 'md',
          align: isButtonAlign(p.align) ? p.align : 'center',
        },
      };
    case 'DIVIDER':
      return {
        id,
        position,
        type: 'DIVIDER',
        props: { kind: isDividerKind(p.kind) ? p.kind : 'line', height: isDividerHeight(p.height) ? p.height : 'md' },
      };
    case 'NOTICE_BANNER':
      return {
        id,
        position,
        type: 'NOTICE_BANNER',
        props: {
          text: typeof p.text === 'string' ? p.text : NOTICE_DEFAULT_TEXT,
          link: normalizeLink(p.link),
          linkLabel: str(p.linkLabel),
          tone: isNoticeTone(p.tone) ? p.tone : 'promo',
          dismissible: typeof p.dismissible === 'boolean' ? p.dismissible : true,
        },
      };
    case 'FEATURE_STRIP':
      return { id, position, type: 'FEATURE_STRIP', props: { items: normalizeItems(p.items, featureItem) } };
    case 'FAQ':
      return {
        id,
        position,
        type: 'FAQ',
        props: { heading: typeof p.heading === 'string' ? p.heading : 'Frequently asked questions', items: normalizeItems(p.items, faqItem) },
      };
    case 'GALLERY':
      return {
        id,
        position,
        type: 'GALLERY',
        props: { heading: str(p.heading), images: normalizeItems(p.images, galleryImage), columns: isGalleryColumns(p.columns) ? p.columns : 3 },
      };
    case 'FOOTER':
      return {
        id,
        position,
        type: 'FOOTER',
        props: footerProps(p),
      };
    case 'NEWSLETTER': {
      // A missing or non-text field gets its default; text the owner cleared stays cleared.
      const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
      return {
        id,
        position,
        type: 'NEWSLETTER',
        props: {
          heading: text(p.heading, NEWSLETTER_DEFAULTS.heading),
          intro: text(p.intro, NEWSLETTER_DEFAULTS.intro),
          buttonLabel: text(p.buttonLabel, NEWSLETTER_DEFAULTS.buttonLabel),
          successMessage: text(p.successMessage, NEWSLETTER_DEFAULTS.successMessage),
        },
      };
    }
    case 'PROMO_RAIL':
      return { id, position, type: 'PROMO_RAIL', props: { heading: str(p.heading), cards: normalizeItems(p.cards, promoCard) } };
    case 'PRODUCT_ROW':
      return {
        id,
        position,
        type: 'PRODUCT_ROW',
        props: {
          heading: typeof p.heading === 'string' ? p.heading : ROW_DEFAULTS.heading,
          source: isRowSource(p.source) ? p.source : 'all',
          productIds: normalizeProductIds(p.productIds),
          limit: normalizeRowLimit(p.limit),
          showSeeAll: typeof p.showSeeAll === 'boolean' ? p.showSeeAll : true,
          seeAllLabel: typeof p.seeAllLabel === 'string' ? p.seeAllLabel : ROW_DEFAULTS.seeAllLabel,
        },
      };
    case 'TESTIMONIALS':
      return {
        id,
        position,
        type: 'TESTIMONIALS',
        props: { heading: typeof p.heading === 'string' ? p.heading : 'What customers say', items: normalizeItems(p.items, testimonialItem) },
      };
  }
}

export function normalizeComponents(raw: unknown): StoreComponent[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, i) => {
    const c = normalizeComponent(item, i);
    return c ? [c] : [];
  });
}

export function normalizePages(raw: unknown): StorePage[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!isObj(item) || typeof item.id !== 'string' || typeof item.slug !== 'string') return [];
    return [{ id: item.id, title: str(item.title), slug: item.slug, components: normalizeComponents(item.components) }];
  });
}

export function normalizeNavigation(raw: unknown): StoreNavigation | null {
  if (!isObj(raw)) return null;
  const links: NavLink[] = Array.isArray(raw.links)
    ? raw.links.flatMap((l) => {
        if (!isObj(l) || typeof l.id !== 'string') return [];
        const target = normalizeLink(l.target);
        return target ? [{ id: l.id, label: str(l.label), target }] : [];
      })
    : [];
  return { style: raw.style === 'sidebar' || raw.style === 'header' ? raw.style : 'navbar', brand: str(raw.brand), links };
}

export function safeHref(href: string): string | null {
  const trimmed = typeof href === 'string' ? href.trim() : '';
  try {
    const url = new URL(trimmed);
    // The URL parser repairs forms like "https:evil.com" and "https:///x";
    // only a literal "scheme://host" works as an address for shoppers.
    if (url.protocol === 'http:' || url.protocol === 'https:')
      return /^https?:\/\/[^/\\]/i.test(trimmed) && url.hostname ? trimmed : null;
    if (url.protocol === 'mailto:') return url.pathname.trim() ? trimmed : null;
    return null;
  } catch {
    return null;
  }
}

// A starter image shipped in public/media: exactly "/media/" plus lowercase
// segments ending in ".svg". No trimming, query, fragment, dots or escapes.
const BUNDLED_MEDIA = /^\/media\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\.svg$/;
export function isBundledMediaPath(src: string): boolean {
  return typeof src === 'string' && src.length <= MAX_URL && BUNDLED_MEDIA.test(src);
}

// An address an <img> may load: http or https only, never mailto, and bounded;
// plus the bundled media folder.
export function safeImageSrc(src: string): string | null {
  if (isBundledMediaPath(src)) return src;
  const href = safeHref(src);
  if (!href || href.length > MAX_URL || href.toLowerCase().startsWith('mailto:')) return null;
  return href;
}

export function slugify(title: string, taken: string[]): string {
  const base =
    title
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'page';
  const unavailable = (s: string) => taken.includes(s) || RESERVED_SLUGS.includes(s) || AVOID_SLUGS.includes(s);
  if (!unavailable(base)) return base;
  for (let n = 2; ; n++) {
    if (!unavailable(`${base}-${n}`)) return `${base}-${n}`;
  }
}

// Which blocks an address shows. No slug is Home. A slug with no matching page
// is not found.
export function selectPage(
  components: StoreComponent[],
  pages: StorePage[],
  slug: string | undefined,
): { components: StoreComponent[]; pageNotFound: boolean } {
  if (!slug) return { components, pageNotFound: false };
  const page = pages.find((p) => p.slug === slug);
  return page ? { components: page.components, pageNotFound: false } : { components: [], pageNotFound: true };
}

export function resolveLink(
  target: LinkTarget,
  pages: StorePage[],
  basePath: string,
): { href: string; external: boolean } | null {
  if (target.kind === 'url') {
    const href = safeHref(target.href);
    return href ? { href, external: true } : null;
  }
  if (target.pageId === HOME_PAGE_ID) return { href: basePath, external: false };
  const found = pages.find((p) => p.id === target.pageId);
  return found ? { href: `${basePath}/${found.slug}`, external: false } : null;
}

const pointsAt = (target: LinkTarget, pageId: string): boolean => target.kind === 'page' && target.pageId === pageId;

const withoutPage = (target: LinkTarget | null, pageId: string) => target && pointsAt(target, pageId) ? null : target;

function clearFooterLinks(footer: FooterProps, pageId: string): FooterProps {
  return {
    ...footer,
    columns: footer.columns.map((col) => ({ ...col, links: col.links.filter((l) => !pointsAt(l.target, pageId)) })),
  };
}

const clearPageLinks = (components: StoreComponent[], pageId: string): StoreComponent[] =>
  components.map((c) => {
    if (c.type === 'HERO') {
      const { buttonLink, slides } = c.props;
      return { ...c, props: {
        ...c.props,
        buttonLink: withoutPage(buttonLink, pageId),
        ...(slides ? { slides: slides.map((s) => ({ ...s, buttonLink: withoutPage(s.buttonLink, pageId) })) } : {}),
      } };
    }
    if (c.type === 'BUTTON' && c.props.link?.kind === 'page' && c.props.link.pageId === pageId)
      return { ...c, props: { ...c.props, link: null } };
    if (c.type === 'NOTICE_BANNER' && c.props.link?.kind === 'page' && c.props.link.pageId === pageId)
      return { ...c, props: { ...c.props, link: null } };
    if (c.type === 'PROMO_RAIL' && c.props.cards.some((k) => k.link && pointsAt(k.link, pageId)))
      return { ...c, props: { ...c.props, cards: c.props.cards.map((k) => (k.link && pointsAt(k.link, pageId) ? { ...k, link: null } : k)) } };
    if (c.type === 'FOOTER' && c.props.columns.some((col) => col.links.some((l) => pointsAt(l.target, pageId))))
      return {
        ...c,
        props: clearFooterLinks(c.props, pageId),
      };
    return c;
  });

export function removePage(draft: StoreDraft, pageId: string): StoreDraft {
  if (pageId === HOME_PAGE_ID) return draft;
  const footer = normalizeSharedFooter(draft.theme?.sharedFooter);
  return {
    ...draft,
    components: clearPageLinks(draft.components, pageId),
    ...(footer ? { theme: { ...draft.theme, sharedFooter: clearFooterLinks(footer, pageId) } } : {}),
    pages: draft.pages
      .filter((p) => p.id !== pageId)
      .map((p) => ({ ...p, components: clearPageLinks(p.components, pageId) })),
    navigation: draft.navigation && {
      ...draft.navigation,
      links: draft.navigation.links.filter((l) => !(l.target.kind === 'page' && l.target.pageId === pageId)),
    },
  };
}

type Validated =
  | { ok: true; layout: StoreComponent[]; pages?: StorePage[]; navigation?: StoreNavigation | null }
  | { ok: false; error: string };

const fail = (error: string): Validated => ({ ok: false, error });

function checkLink(target: LinkTarget | null, where: string, longWhere = where): string | null {
  if (target?.kind !== 'url') return null;
  if (target.href.length > MAX_URL) return `${longWhere} address is too long`;
  return safeHref(target.href) ? null : `${where} has an unsafe URL`;
}

// What a link points to, in words: its page's title, Home, or its address.
export const linkTargetName = (target: LinkTarget, pages: StorePage[]): string => {
  if (target.kind === 'url') return target.href;
  if (target.pageId === HOME_PAGE_ID) return 'Home';
  const page = pages.find((p) => p.id === target.pageId);
  return page ? page.title || page.slug : 'Home';
};

type ItemBlock = Extract<StoreComponent, { type: 'FEATURE_STRIP' | 'FAQ' | 'TESTIMONIALS' }>;

// Limits, lengths, unique item ids and the raw input's list and icons; normalizing repairs these, so the sent values are checked.
function checkItemBlock(b: ItemBlock, rawProps: unknown, where: string): string | null {
  const rawItems = isObj(rawProps) ? rawProps.items : undefined;
  if (rawItems !== undefined && !Array.isArray(rawItems)) return `${where}: block "${b.id}" items must be a list`;
  const tooLong = (v: string, max: number) => v.length > max;
  const ids = new Set<string>();
  for (const item of b.props.items) {
    if (ids.has(item.id)) return `${where}: duplicate item id "${item.id}"`;
    ids.add(item.id);
  }
  switch (b.type) {
    case 'FEATURE_STRIP':
      if (b.props.items.length > MAX_FEATURES) return `${where}: feature strip has more than ${MAX_FEATURES} items`;
      if (Array.isArray(rawItems) && rawItems.some((r) => isObj(r) && r.icon !== undefined && !isFeatureIcon(r.icon))) {
        return `${where}: block "${b.id}" has an invalid icon`;
      }
      for (const item of b.props.items) {
        if (tooLong(item.title, MAX_LABEL)) return `${where}: feature strip title is too long`;
        if (tooLong(item.text, MAX_FEATURE_TEXT)) return `${where}: feature strip text is too long`;
      }
      return null;
    case 'FAQ':
      if (tooLong(b.props.heading, MAX_TITLE)) return `${where}: faq heading is too long`;
      if (b.props.items.length > MAX_FAQ) return `${where}: faq has more than ${MAX_FAQ} items`;
      for (const item of b.props.items) {
        if (tooLong(item.question, MAX_TITLE)) return `${where}: faq question is too long`;
        if (tooLong(item.answer, MAX_ANSWER)) return `${where}: faq answer is too long`;
      }
      return null;
    case 'TESTIMONIALS':
      if (tooLong(b.props.heading, MAX_TITLE)) return `${where}: testimonials heading is too long`;
      if (b.props.items.length > MAX_TESTIMONIALS) return `${where}: testimonials has more than ${MAX_TESTIMONIALS} items`;
      for (const item of b.props.items) {
        if (tooLong(item.quote, MAX_QUOTE)) return `${where}: testimonials quote is too long`;
        if (tooLong(item.name, MAX_LABEL)) return `${where}: testimonials name is too long`;
        if (tooLong(item.place, MAX_LABEL)) return `${where}: testimonials place is too long`;
      }
      return null;
  }
}

// Image and link lists: limits, lengths, safe addresses and links, unique ids across the whole block, and the raw input's lists.
function checkGalleryBlock(b: Extract<StoreComponent, { type: 'GALLERY' }>, rawProps: unknown, where: string): string | null {
  const rawImages = isObj(rawProps) ? rawProps.images : undefined;
  if (rawImages !== undefined && !Array.isArray(rawImages)) return `${where}: block "${b.id}" images must be a list`;
  if (b.props.heading.length > MAX_TITLE) return `${where}: gallery heading is too long`;
  if (b.props.images.length > MAX_GALLERY) return `${where}: gallery has more than ${MAX_GALLERY} images`;
  const ids = new Set<string>();
  for (const image of b.props.images) {
    if (ids.has(image.id)) return `${where}: duplicate item id "${image.id}"`;
    ids.add(image.id);
    if (image.alt.length > MAX_ALT) return `${where}: gallery alt text is too long`;
    if (image.imageUrl.length > MAX_URL) return `${where}: gallery image address is too long`;
    // An unfilled image is allowed (and skipped when shown); a filled one must be a safe address.
    if (image.imageUrl !== '' && !safeImageSrc(image.imageUrl)) return `${where}: gallery image address is unsafe`;
  }
  if (isObj(rawProps) && rawProps.columns !== undefined && !isGalleryColumns(rawProps.columns)) return `${where}: block "${b.id}" has an invalid column count`;
  return null;
}

function checkFooter(footer: FooterProps, rawProps: unknown, where: string, blockId?: string): string | null {
  const subject = blockId ? `${where}: block "${blockId}"` : where;
  const rawColumns = isObj(rawProps) ? rawProps.columns : undefined;
  if (rawColumns !== undefined && !Array.isArray(rawColumns)) return `${subject} columns must be a list`;
  if (Array.isArray(rawColumns) && rawColumns.some((c) => isObj(c) && c.links !== undefined && !Array.isArray(c.links))) {
    return `${subject} links must be a list`;
  }
  // Normalizing drops a link without a valid target, so check what was sent.
  if (Array.isArray(rawColumns)) {
    for (const c of rawColumns) {
      if (isObj(c) && Array.isArray(c.links) && c.links.some((l) => isObj(l) && typeof l.id === 'string' && l.id !== '' && normalizeLink(l.target) === null)) {
        return `${where}: footer link has an invalid target`;
      }
    }
  }
  if (footer.columns.length > MAX_FOOTER_COLUMNS) return `${where}: footer has more than ${MAX_FOOTER_COLUMNS} columns`;
  if (footer.copyright.length > MAX_SUBTITLE) return `${where}: footer copyright is too long`;
  const ids = new Set<string>();
  const seen = (id: string) => {
    if (ids.has(id)) return true;
    ids.add(id);
    return false;
  };
  for (const column of footer.columns) {
    if (seen(column.id)) return `${where}: duplicate item id "${column.id}"`;
    if (column.heading.length > MAX_LABEL) return `${where}: footer heading is too long`;
    if (column.links.length > MAX_FOOTER_LINKS) return `${where}: footer has more than ${MAX_FOOTER_LINKS} links per column`;
    for (const link of column.links) {
      if (seen(link.id)) return `${where}: duplicate item id "${link.id}"`;
      if (link.label.length > MAX_LABEL) return `${where}: footer link label is too long`;
      const error = checkLink(link.target, `${where}: footer link`);
      if (error) return error;
    }
  }
  return null;
}

// Normalizing repairs a bad list or background, so these are checked on what was sent.
function checkPromoRail(b: Extract<StoreComponent, { type: 'PROMO_RAIL' }>, rawProps: unknown, where: string): string | null {
  const rawCards = isObj(rawProps) ? rawProps.cards : undefined;
  if (rawCards !== undefined && !Array.isArray(rawCards)) return `${where}: block "${b.id}" cards must be a list`;
  if (Array.isArray(rawCards) && rawCards.some((c) => isObj(c) && c.background !== undefined && c.background !== null && !(typeof c.background === 'string' && HEX_COLOR.test(c.background)))) {
    return `${where}: promo card has an invalid background`;
  }
  if (b.props.heading.length > MAX_TITLE) return `${where}: promo rail heading is too long`;
  if (b.props.cards.length > MAX_PROMO_CARDS) return `${where}: promo rail has more than ${MAX_PROMO_CARDS} cards`;
  const ids = new Set<string>();
  for (const card of b.props.cards) {
    if (ids.has(card.id)) return `${where}: duplicate item id "${card.id}"`;
    ids.add(card.id);
    if (card.heading.length > MAX_TITLE) return `${where}: promo card heading is too long`;
    if (card.subline.length > MAX_SUBTITLE) return `${where}: promo card subline is too long`;
    if (card.finePrint.length > MAX_SUBTITLE) return `${where}: promo card fine print is too long`;
    if (card.imageUrl.length > MAX_URL) return `${where}: promo card image address is too long`;
    // An unfilled image is allowed; a filled one must be a safe address.
    if (card.imageUrl !== '' && !safeImageSrc(card.imageUrl)) return `${where}: promo card image address is unsafe`;
    const error = checkLink(card.link, `${where}: promo card link`);
    if (error) return error;
  }
  return null;
}

// Normalizing repairs a bad source, limit or id, so these are checked on what was sent.
function checkProductRow(b: Extract<StoreComponent, { type: 'PRODUCT_ROW' }>, rawProps: unknown, where: string): string | null {
  if (b.props.heading.length > MAX_TITLE) return `${where}: product row heading is too long`;
  if (b.props.seeAllLabel.length > MAX_LABEL) return `${where}: product row see all label is too long`;
  if (!isObj(rawProps)) return null;
  const { productIds, source, limit } = rawProps;
  if (productIds !== undefined) {
    if (!Array.isArray(productIds) || productIds.some((v) => typeof v !== 'string' || v === '')) return `${where}: block "${b.id}" has an invalid product id`;
    if (productIds.length > MAX_PICKED) return `${where}: product row has more than ${MAX_PICKED} picked products`;
    if (productIds.some((v) => v.length > MAX_PRODUCT_ID)) return `${where}: product row product id is too long`;
  }
  if (source !== undefined && !isRowSource(source)) return `${where}: block "${b.id}" has an invalid source`;
  if (limit !== undefined && !(typeof limit === 'number' && limit >= 1 && limit <= MAX_ROW_LIMIT)) return `${where}: block "${b.id}" has an invalid limit`;
  return null;
}

function checkHeroContent(hero: HeroContent, where: string): string | null {
  if (hero.title.length > MAX_TITLE) return `${where}: hero title is too long`;
  if (hero.subtitle.length > MAX_SUBTITLE) return `${where}: hero subtitle is too long`;
  if (hero.buttonLabel.length > MAX_LABEL) return `${where}: hero button label is too long`;
  const linkError = checkLink(hero.buttonLink, `${where}: hero button`, `${where}: hero button link`);
  if (linkError) return linkError;
  if (hero.imageUrl !== undefined) {
    if (hero.imageUrl.length > MAX_URL) return `${where}: hero image address is too long`;
    if (!safeImageSrc(hero.imageUrl)) return `${where}: hero image address is unsafe`;
  }
  return null;
}

export function validateStorefrontSettings(theme: unknown): string | null {
  if (!isObj(theme)) return null;
  // The store name moved here from navigation.brand, which was limited the same way.
  if (theme.brandName !== undefined && (typeof theme.brandName !== 'string' || theme.brandName.length > MAX_LABEL)) {
    return 'Store name is invalid or too long.';
  }
  if (theme.showCategoryLinks !== undefined && typeof theme.showCategoryLinks !== 'boolean') {
    return 'Category navigation setting is invalid.';
  }
  if (theme.sharedFooter == null) return null;
  const footer = normalizeSharedFooter(theme.sharedFooter);
  return footer ? checkFooter(footer, theme.sharedFooter, 'Shared footer') : 'Shared footer is invalid.';
}

function checkBlocks(raw: unknown, where: string): { error: string } | { blocks: StoreComponent[] } {
  if (!Array.isArray(raw)) return { error: `${where} must be a list` };
  if (raw.some((b) => !isObj(b) || !isBlockType(b.type))) return { error: `${where} has an unknown block type` };
  const blocks = normalizeComponents(raw);
  if (blocks.length !== raw.length) return { error: `${where} has an invalid block` };
  if (blocks.length > MAX_BLOCKS) return { error: `${where} has more than ${MAX_BLOCKS} blocks` };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const bad = layoutError((raw[i] as Obj).layout);
    if (bad) return { error: `${where}: block "${b.id}" ${bad}` };
    const tooLong = (v: string, max: number) => v.length > max;
    switch (b.type) {
      case 'HERO': {
        const error = checkHeroContent(b.props, where);
        if (error) return { error };
        const rawProps = (raw[i] as Obj).props;
        const slides = b.props.slides ?? [];
        if (isObj(rawProps) && rawProps.slides !== undefined &&
          (!Array.isArray(rawProps.slides) || rawProps.slides.length !== slides.length || slides.length > MAX_HERO_SLIDES ||
            new Set(slides.map(({ id }) => id)).size !== slides.length)) {
          return { error: `${where}: invalid hero slides` };
        }
        for (const slide of slides) {
          const slideError = checkHeroContent(slide, where);
          if (slideError) return { error: slideError };
        }
        break;
      }
      case 'TEXT_BLOCK':
        if (tooLong(b.props.heading, MAX_TITLE)) return { error: `${where}: text heading is too long` };
        if (tooLong(b.props.content, MAX_CONTENT)) return { error: `${where}: text content is too long` };
        break;
      case 'PRODUCT_GRID': {
        if (tooLong(b.props.heading, MAX_TITLE)) return { error: `${where}: product grid heading is too long` };
        // Normalizing drops an invalid count, so check what was sent.
        const rawProps = (raw[i] as Obj).props;
        if (isObj(rawProps) && rawProps.columns !== undefined && !isGridColumns(rawProps.columns))
          return { error: `${where}: block "${b.id}" has an invalid column count` };
        break;
      }
      case 'IMAGE': {
        const { imageUrl, alt, caption } = b.props;
        if (tooLong(alt, MAX_ALT)) return { error: `${where}: image alt text is too long` };
        if (tooLong(caption, MAX_CAPTION)) return { error: `${where}: image caption is too long` };
        if (tooLong(imageUrl, MAX_URL)) return { error: `${where}: image address is too long` };
        // An unfilled block is allowed; a filled one must be a safe address.
        if (imageUrl !== '' && !safeImageSrc(imageUrl)) return { error: `${where}: image address is unsafe` };
        // Normalizing repairs an unknown ratio, so check what was sent.
        const rawProps = (raw[i] as Obj).props;
        if (isObj(rawProps) && rawProps.aspect !== undefined && !isImageAspect(rawProps.aspect))
          return { error: `${where}: block "${b.id}" has an invalid aspect ratio` };
        break;
      }
      case 'BUTTON': {
        if (tooLong(b.props.label, MAX_LABEL)) return { error: `${where}: button label is too long` };
        const linkError = checkLink(b.props.link, `${where}: button link`);
        if (linkError) return { error: linkError };
        // Normalizing repairs an unknown choice, so check what was sent.
        const rawProps = (raw[i] as Obj).props;
        if (isObj(rawProps)) {
          if (rawProps.style !== undefined && !isButtonStyle(rawProps.style)) return { error: `${where}: block "${b.id}" has an invalid style` };
          if (rawProps.size !== undefined && !isButtonSize(rawProps.size)) return { error: `${where}: block "${b.id}" has an invalid size` };
          if (rawProps.align !== undefined && !isButtonAlign(rawProps.align)) return { error: `${where}: block "${b.id}" has an invalid alignment` };
        }
        break;
      }
      case 'NOTICE_BANNER': {
        if (tooLong(b.props.text, MAX_SUBTITLE)) return { error: `${where}: notice banner text is too long` };
        if (tooLong(b.props.linkLabel, MAX_LABEL)) return { error: `${where}: notice banner link label is too long` };
        const linkError = checkLink(b.props.link, `${where}: notice banner link`);
        if (linkError) return { error: linkError };
        const rawProps = (raw[i] as Obj).props;
        if (isObj(rawProps) && rawProps.tone !== undefined && !isNoticeTone(rawProps.tone)) return { error: `${where}: block "${b.id}" has an invalid tone` };
        break;
      }
      case 'DIVIDER': {
        const rawProps = (raw[i] as Obj).props;
        if (isObj(rawProps)) {
          if (rawProps.kind !== undefined && !isDividerKind(rawProps.kind)) return { error: `${where}: block "${b.id}" has an invalid kind` };
          if (rawProps.height !== undefined && !isDividerHeight(rawProps.height)) return { error: `${where}: block "${b.id}" has an invalid height` };
        }
        break;
      }
      case 'FEATURE_STRIP':
      case 'FAQ':
      case 'TESTIMONIALS': {
        const error = checkItemBlock(b, (raw[i] as Obj).props, where);
        if (error) return { error };
        break;
      }
      case 'GALLERY': {
        const error = checkGalleryBlock(b, (raw[i] as Obj).props, where);
        if (error) return { error };
        break;
      }
      case 'FOOTER': {
        const error = checkFooter(b.props, (raw[i] as Obj).props, where, b.id);
        if (error) return { error };
        break;
      }
      case 'PROMO_RAIL': {
        const error = checkPromoRail(b, (raw[i] as Obj).props, where);
        if (error) return { error };
        break;
      }
      case 'PRODUCT_ROW': {
        const error = checkProductRow(b, (raw[i] as Obj).props, where);
        if (error) return { error };
        break;
      }
      case 'CONTACT_FORM':
        if (tooLong(b.props.heading, MAX_TITLE)) return { error: `${where}: contact heading is too long` };
        if (tooLong(b.props.intro, MAX_SUBTITLE)) return { error: `${where}: contact intro is too long` };
        break;
      case 'NEWSLETTER':
        if (tooLong(b.props.heading, MAX_TITLE)) return { error: `${where}: newsletter heading is too long` };
        if (tooLong(b.props.intro, MAX_SUBTITLE)) return { error: `${where}: newsletter intro is too long` };
        if (tooLong(b.props.buttonLabel, MAX_LABEL)) return { error: `${where}: newsletter button label is too long` };
        if (tooLong(b.props.successMessage, MAX_SUBTITLE)) return { error: `${where}: newsletter success message is too long` };
        break;
    }
  }
  return { blocks };
}

export function validateContent(input: { layout: unknown; pages?: unknown; navigation?: unknown }): Validated {
  const home = checkBlocks(input.layout, 'layout');
  if ('error' in home) return fail(home.error);
  const result: Extract<Validated, { ok: true }> = { ok: true, layout: home.blocks };
  const blockIds = new Set<string>();
  const claimBlocks = (blocks: StoreComponent[]): string | null => {
    for (const b of blocks) {
      if (blockIds.has(b.id)) return `duplicate block id "${b.id}"`;
      blockIds.add(b.id);
    }
    return null;
  };
  const homeDup = claimBlocks(home.blocks);
  if (homeDup) return fail(homeDup);

  if (input.pages !== undefined) {
    if (!Array.isArray(input.pages)) return fail('pages must be a list');
    if (input.pages.length > MAX_PAGES) return fail(`at most ${MAX_PAGES} pages are allowed`);
    const pages: StorePage[] = [];
    const slugs = new Set<string>();
    const pageIds = new Set<string>();
    for (const raw of input.pages) {
      if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.slug !== 'string' || typeof raw.title !== 'string') {
        return fail('a page is malformed');
      }
      if (raw.id === HOME_PAGE_ID) return fail(`page id "${HOME_PAGE_ID}" is reserved`);
      if (pageIds.has(raw.id)) return fail(`duplicate page id "${raw.id}"`);
      pageIds.add(raw.id);
      if (raw.title.length > MAX_TITLE) return fail('a page title is too long');
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(raw.slug) || RESERVED_SLUGS.includes(raw.slug)) {
        return fail(`page slug "${raw.slug}" is not allowed`);
      }
      if (slugs.has(raw.slug)) return fail(`duplicate page slug "${raw.slug}"`);
      slugs.add(raw.slug);
      const blocks = checkBlocks(raw.components, `page "${raw.title}"`);
      if ('error' in blocks) return fail(blocks.error);
      const dup = claimBlocks(blocks.blocks);
      if (dup) return fail(dup);
      pages.push({ id: raw.id, title: raw.title, slug: raw.slug, components: blocks.blocks });
    }
    result.pages = pages;
  }

  if (input.navigation !== undefined) {
    if (input.navigation === null) {
      result.navigation = null;
    } else {
      if (!isObj(input.navigation)) return fail('navigation is malformed');
      const nav = normalizeNavigation(input.navigation);
      const rawLinks = input.navigation.links;
      if (!nav || (rawLinks !== undefined && (!Array.isArray(rawLinks) || rawLinks.length !== nav.links.length))) {
        return fail('navigation is malformed');
      }
      if (nav.links.length > MAX_LINKS) return fail(`at most ${MAX_LINKS} navigation links are allowed`);
      if (nav.brand.length > MAX_LABEL) return fail('navigation brand is too long');
      const linkIds = new Set<string>();
      for (const l of nav.links) {
        if (linkIds.has(l.id)) return fail(`duplicate navigation link id "${l.id}"`);
        linkIds.add(l.id);
        if (l.label.length > MAX_LABEL) return fail('a navigation label is too long');
        const linkError = checkLink(l.target, 'a navigation link');
        if (linkError) return fail(linkError);
      }
      result.navigation = nav;
    }
  }
  return result;
}
