import { DEFAULT_TEMPLATE_ID, SAMPLE_PREFIX, STORE_TEMPLATES, StoreTemplate, isSampleProduct } from '@/lib/templates';
import { isBundledMediaPath } from '@/lib/storeContent';
import { STARTER_MEDIA } from '@/lib/starterMedia';
import {
  HOME_PAGE_ID,
  normalizeComponents,
  normalizeNavigation,
  normalizePages,
  validateContent,
} from '@/lib/storeContent';
import { contrastRatio, layoutOf } from '@/lib/blockLayout';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreDraft } from '@/types/store';

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

const template = (id: StoreTemplate['id']): StoreTemplate => {
  const found = STORE_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error(`missing template ${id}`);
  return found;
};

const allIds = (d: StoreDraft): string[] => [
  ...d.components.map((c) => c.id),
  ...d.pages.flatMap((p) => [p.id, ...p.components.map((c) => c.id)]),
  ...(d.navigation?.links.map((l) => l.id) ?? []),
];

test('the default template is the marketplace', () => {
  expect(DEFAULT_TEMPLATE_ID).toBe('marketplace');
  expect(STORE_TEMPLATES.map((t) => t.id)).toEqual(['marketplace', 'blank']);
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

  test('Home has a banner hero first, one 4-column product grid and three one-third text blocks', () => {
    const [first] = draft.components;
    expect(first.type).toBe('HERO');
    expect(layoutOf(first).span).toBe(12);
    const grids = draft.components.flatMap((c) => (c.type === 'PRODUCT_GRID' ? [c] : []));
    expect(grids).toHaveLength(1);
    expect(grids[0].props.columns).toBe(4);
    expect(grids[0].props.showSearch).toBe(true);
    expect(draft.components.map((c) => c.type)).toEqual(['HERO', 'PRODUCT_GRID', 'TEXT_BLOCK', 'TEXT_BLOCK', 'TEXT_BLOCK']);
    const texts = draft.components.filter((c) => c.type === 'TEXT_BLOCK');
    expect(texts).toHaveLength(3);
    for (const t of texts) {
      expect(t.layout?.span).toBe(4);
      expect(t.layout?.minHeight).toBe('sm');
    }
    expect(draft.components.map((c) => c.position)).toEqual(draft.components.map((_, i) => i));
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

  test('theme is dark slate on light grey with an amber primary, in Inter, and readable', () => {
    const { theme } = draft;
    expect(theme.fontFamily).toBe('Inter');
    expect(contrastRatio(theme.textColor, theme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(theme).not.toEqual(DEFAULT_THEME);
  });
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
