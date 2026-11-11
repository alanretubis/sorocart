// Catalogue of the bundled starter pictures (original artwork drawn in code by
// src/lib/starterMediaArt.ts and written to public/media by
// `npm run media:generate`). Paths are same-origin and pass isBundledMediaPath.

export type TemplateId = 'marketplace' | 'retail' | 'clothing' | 'cosmetics' | 'sports' | 'blank';

export type MediaTemplateId = Exclude<TemplateId, 'blank'>;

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
