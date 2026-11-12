// Catalogue of the bundled starter pictures (original artwork drawn in code by
// src/lib/starterMediaArt.ts and written to public/media by
// `npm run media:generate`). Paths are same-origin and pass isBundledMediaPath.

export type TemplateId = 'marketplace' | 'retail' | 'clothing' | 'cosmetics' | 'sports' | 'blank';

export type MediaTemplateId = Exclude<TemplateId, 'blank'>;

export type IconName =
  | 'bag' | 'box' | 'tag' | 'cart' | 'gift'
  | 'shirt' | 'dress' | 'hanger' | 'stack'
  | 'bottle' | 'jar' | 'lipstick' | 'droplet' | 'leaf'
  | 'ball' | 'shoe' | 'dumbbell' | 'racket' | 'trophy';

// The one list of icons each template's pictures draw (src/lib/starterMediaArt.ts
// receives it). Product picture k shows icons[k % icons.length], so a sample
// product's name must fit that icon (see productIcon); promo picture k shows
// promoIcon(id, k).
export const MEDIA_ICONS: Record<MediaTemplateId, readonly IconName[]> = {
  marketplace: ['box', 'cart', 'bag', 'tag'],
  retail: ['bag', 'gift', 'tag', 'cart'],
  clothing: ['shirt', 'dress', 'hanger', 'stack'],
  cosmetics: ['bottle', 'jar', 'lipstick', 'droplet', 'leaf'],
  sports: ['ball', 'shoe', 'dumbbell', 'racket', 'trophy'],
};

// The icon on product picture k (0-based) of a template.
export const productIcon = (id: MediaTemplateId, k: number): IconName => MEDIA_ICONS[id][k % MEDIA_ICONS[id].length];

// The icon on promo picture k (0-based): the list shifted by one, so the first
// promo does not repeat the hero's main icon. A promo card's heading must fit it.
export const promoIcon = (id: MediaTemplateId, k: number): IconName => MEDIA_ICONS[id][(k + 1) % MEDIA_ICONS[id].length];

export interface StarterMediaSet {
  hero: string;
  promos: readonly string[];
  products: readonly string[];
  thumb: string;
}

export const PROMO_COUNT = 4;
export const PRODUCT_COUNT = 8;

function mediaSet(id: MediaTemplateId): StarterMediaSet {
  const at = (file: string) => `/media/${id}/${file}`;
  return {
    hero: at('hero.svg'),
    promos: Array.from({ length: PROMO_COUNT }, (_, i) => at(`promo-${i + 1}.svg`)),
    products: Array.from({ length: PRODUCT_COUNT }, (_, i) => at(`product-${i + 1}.svg`)),
    thumb: at('thumb.svg'),
  };
}

export const STARTER_MEDIA: Record<MediaTemplateId, StarterMediaSet> = {
  marketplace: mediaSet('marketplace'),
  retail: mediaSet('retail'),
  clothing: mediaSet('clothing'),
  cosmetics: mediaSet('cosmetics'),
  sports: mediaSet('sports'),
};

export const MEDIA_COLLECTION_LABELS: Readonly<Record<MediaTemplateId, string>> = {
  marketplace: 'Marketplace', retail: 'Retail', clothing: 'Clothing', cosmetics: 'Cosmetics', sports: 'Sports',
};

export interface SelectableStarterImage {
  readonly id: string;
  readonly path: string;
  readonly collection: MediaTemplateId;
  readonly kind: 'hero' | 'promo' | 'product';
  readonly label: string;
}

// Derive the selectable set from the same paths and icon helpers as the art and
// templates. Preview thumbnails are intentionally absent.
export const SELECTABLE_STARTER_IMAGES: readonly SelectableStarterImage[] = Object.freeze(
  (Object.keys(STARTER_MEDIA) as MediaTemplateId[]).flatMap((collection) => {
    const set = STARTER_MEDIA[collection];
    const entry = (kind: SelectableStarterImage['kind'], path: string, icon: IconName, index?: number): SelectableStarterImage => Object.freeze({
      id: `${collection}-${kind}${index === undefined ? '' : `-${index + 1}`}`,
      path, collection, kind,
      label: `${MEDIA_COLLECTION_LABELS[collection]} — ${kind}${index === undefined ? '' : ` ${index + 1}`} — ${icon}`,
    });
    return [
      entry('hero', set.hero, MEDIA_ICONS[collection][0]),
      ...set.promos.map((path, i) => entry('promo', path, promoIcon(collection, i), i)),
      ...set.products.map((path, i) => entry('product', path, productIcon(collection, i), i)),
    ];
  }),
);
