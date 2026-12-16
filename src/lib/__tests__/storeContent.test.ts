import {
  HOME_PAGE_ID,
  MAX_BLOCKS,
  MAX_LABEL,
  MAX_LINKS,
  MAX_PAGES,
  MAX_PICKED,
  MAX_PROMO_CARDS,
  MAX_SUBTITLE,
  MAX_TITLE,
  MAX_ROW_LIMIT,
  MAX_URL,
  createComponent,
  isBundledMediaPath,
  normalizeComponents,
  normalizeNavigation,
  normalizePages,
  removePage,
  resolveLink,
  safeImageSrc,
  safeHref,
  slugify,
  validateContent,
  validateStorefrontSettings,
} from '@/lib/storeContent';
import { StoreComponent, StoreDraft, StorePage } from '@/types/store';
import { THEME_PRESETS } from '@/lib/themePresets';

const theme = THEME_PRESETS[0].theme;
const hero = (id: string, buttonLink: unknown = null): StoreComponent =>
  ({
    id,
    position: 0,
    type: 'HERO',
    props: { title: 'T', subtitle: '', buttonLabel: 'Go', buttonLink, align: 'center' },
  }) as StoreComponent;
const page = (id: string, slug: string, components: StoreComponent[] = []): StorePage => ({
  id,
  title: id,
  slug,
  components,
});
test('validateContent rejects an over-long hero button address', () => {
  expect(validateContent({ layout: [hero('h', { kind: 'url', href: 'https://example.com/' + 'a'.repeat(MAX_URL) })] })).toEqual({
    ok: false,
    error: 'layout: hero button link address is too long',
  });
});
const heroProps = (c: StoreComponent) => (c.type === 'HERO' ? c.props : null);

test('legacy hero keeps its title and gains empty settings', () => {
  expect(normalizeComponents([{ id: 'h', type: 'HERO', props: { title: 'Mine' }, position: 0 }])[0].props).toEqual({
    title: 'Mine',
    subtitle: '',
    buttonLabel: '',
    buttonLink: null,
    align: 'center',
  });
});

test('normalizeComponents keeps id and position, drops unknown types and never invents text', () => {
  const out = normalizeComponents([
    { id: 'a', type: 'HERO', position: 3 },
    { id: 'b', type: 'TEXT_BLOCK', props: {}, position: 1 },
    { id: 'c', type: 'NOPE', props: {}, position: 2 },
  ]);
  expect(out).toHaveLength(2);
  expect(out[0]).toMatchObject({ id: 'a', position: 3 });
  expect(heroProps(out[0])?.title).toBe('');
  expect(out[1].props).toEqual({ heading: '', content: '' });
});

test('contact heading: missing or non-string becomes Contact Us, explicit empty stays empty', () => {
  const heading = (props: unknown) =>
    normalizeComponents([{ id: 'c', type: 'CONTACT_FORM', props, position: 0 }])[0].props;
  expect(heading({})).toEqual({ heading: 'Contact Us', intro: '' });
  expect(heading({ heading: 5 })).toEqual({ heading: 'Contact Us', intro: '' });
  expect(normalizeComponents([{ id: 'c', type: 'CONTACT_FORM', position: 0 }])[0].props).toEqual({ heading: 'Contact Us', intro: '' });
  expect(heading({ heading: '' })).toEqual({ heading: '', intro: '' });
  expect(heading({ heading: 'Hi' })).toEqual({ heading: 'Hi', intro: '' });
});

test('createComponent supplies starter text', () => {
  expect(createComponent('HERO', 'x', 0).props).toEqual({
    title: 'New Hero Title',
    subtitle: '',
    buttonLabel: '',
    buttonLink: null,
    align: 'center',
  });
  expect(createComponent('TEXT_BLOCK', 'x', 1).props).toEqual({ heading: '', content: 'Edit this text...' });
  expect(createComponent('PRODUCT_GRID', 'x', 2).props).toEqual({ heading: '', showSearch: true });
  expect(createComponent('CONTACT_FORM', 'x', 3)).toEqual({
    id: 'x',
    position: 3,
    type: 'CONTACT_FORM',
    props: { heading: 'Contact Us', intro: '' },
  });
});

test('normalizePages and normalizeNavigation survive junk input', () => {
  for (const junk of [null, undefined, 5, 'x', {}, [null, 1, 'a', {}]]) {
    expect(normalizePages(junk)).toEqual([]);
  }
  for (const junk of [null, undefined, 5, 'x', [], [1]]) {
    expect(normalizeNavigation(junk)).toBeNull();
  }
  expect(normalizePages([{ id: 'p', title: 'P', slug: 'p', components: 'bad' }])).toEqual([{ ...page('p', 'p'), title: 'P' }]);
  expect(normalizeNavigation({ style: 'weird', brand: 3, links: 'bad' })).toEqual({
    style: 'navbar',
    brand: '',
    links: [],
  });
});

test('safeHref allows only web and mail links', () => {
  expect(safeHref(' https://a.example/x ')).toBe('https://a.example/x');
  expect(safeHref('mailto:a@b.example')).toBe('mailto:a@b.example');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '/x', 'a.example', '']) {
    expect(safeHref(bad)).toBeNull();
  }
});

test('safeHref rejects addresses that would not work', () => {
  for (const bad of ['http:x', 'https:evil.com', 'https:///x', 'mailto:', 'mailto:  ', 'https://']) {
    expect(safeHref(bad)).toBeNull();
  }
  for (const ok of ['https://example.com', 'http://localhost:3000/x', 'mailto:a@b.co']) {
    expect(safeHref(ok)).toBe(ok);
  }
});

test('slugify is unique, reserves preview and survives non-latin titles', () => {
  expect(slugify('About Us!', [])).toBe('about-us');
  expect(slugify('About Us', ['about-us'])).toBe('about-us-2');
  expect(slugify('Preview', [])).toBe('preview-2');
  expect(slugify('关于', [])).toBe('page');
  for (const word of ['Cart', 'Checkout', 'Order', 'Orders']) expect(slugify(word, [])).toBe(`${word.toLowerCase()}-2`);
  expect(slugify('关于', ['page'])).toBe('page-2');
});

test('resolveLink hides links to missing pages and unsafe URLs', () => {
  const pages = [page('p1', 'about')];
  expect(resolveLink({ kind: 'page', pageId: 'p1' }, pages, '/store/K')).toEqual({ href: '/store/K/about', external: false });
  expect(resolveLink({ kind: 'page', pageId: HOME_PAGE_ID }, pages, '/store/K')).toEqual({ href: '/store/K', external: false });
  expect(resolveLink({ kind: 'page', pageId: 'gone' }, pages, '/store/K')).toBeNull();
  expect(resolveLink({ kind: 'url', href: 'javascript:alert(1)' }, pages, '/store/K')).toBeNull();
  expect(resolveLink({ kind: 'url', href: 'https://a.example' }, pages, '/store/K')).toEqual({ href: 'https://a.example', external: true });
});

test('removePage removes the page plus nav links and hero buttons pointing at it', () => {
  const to = { kind: 'page', pageId: 'p1' };
  const keep = { kind: 'url', href: 'https://a.example' };
  const draft: StoreDraft = {
    components: [hero('h-home', to)],
    theme,
    pages: [page('p1', 'about'), page('p2', 'faq', [hero('h-other', to), hero('h-keep', keep)])],
    navigation: {
      style: 'navbar',
      brand: 'B',
      links: [
        { id: 'l1', label: 'About', target: { kind: 'page', pageId: 'p1' } },
        { id: 'l2', label: 'FAQ', target: { kind: 'page', pageId: 'p2' } },
      ],
    },
  };
  const out = removePage(draft, 'p1');
  expect(out.pages.map((p) => p.id)).toEqual(['p2']);
  expect(out.navigation?.links.map((l) => l.id)).toEqual(['l2']);
  expect(heroProps(out.components[0])?.buttonLink).toBeNull();
  expect(heroProps(out.pages[0].components[0])?.buttonLink).toBeNull();
  expect(heroProps(out.pages[0].components[1])?.buttonLink).toEqual(keep);
  expect(draft.pages).toHaveLength(2);
  expect(removePage({ ...draft, navigation: null }, 'p1').navigation).toBeNull();
});

test('normalizeNavigation keeps the header style, and an unknown style becomes navbar', () => {
  expect(normalizeNavigation({ style: 'header', brand: 'B', links: [] })?.style).toBe('header');
  expect(normalizeNavigation({ style: 'weird', brand: 'B', links: [] })?.style).toBe('navbar');
});

describe('validateContent', () => {
  const layout = [createComponent('TEXT_BLOCK', 't', 0)];
  const long = (n: number) => 'x'.repeat(n);
  const heroWith = (over: Record<string, unknown>) => [
    { ...createComponent('HERO', 'h', 0), props: { ...createComponent('HERO', 'h', 0).props, ...over } },
  ];
  const nav = (over: Record<string, unknown>) => ({ style: 'navbar', brand: 'B', links: [], ...over });
  const link = (i: number, over: Record<string, unknown> = {}) => ({
    id: `l${i}`,
    label: 'L',
    target: { kind: 'page', pageId: 'home' },
    ...over,
  });
  const bad = (input: Parameters<typeof validateContent>[0]) => expect(validateContent(input).ok).toBe(false);

  test('accepts a valid draft and returns normalized values', () => {
    const r = validateContent({ layout, pages: [page('p', 'about', [createComponent('TEXT_BLOCK', 'other', 0)])], navigation: nav({ links: [link(1)] }) });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.pages).toHaveLength(1);
      expect(r.navigation?.links).toHaveLength(1);
    }
  });
  test('validateContent accepts a header navigation', () => {
    const r = validateContent({ layout, navigation: nav({ style: 'header' }) });
    expect(r.ok && r.navigation?.style).toBe('header');
  });

  test('accepts a legacy layout with no pages or navigation', () => {
    const r = validateContent({ layout: [{ id: 'h', type: 'HERO', props: { title: 'Mine' }, position: 0 }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect('pages' in r).toBe(false);
      expect('navigation' in r).toBe(false);
    }
  });
  test('explicit null navigation is kept', () => {
    const r = validateContent({ layout, navigation: null });
    expect(r.ok && r.navigation).toBeNull();
    expect(r.ok && 'navigation' in r).toBe(true);
  });
  test('rejects non-array layout, pages and bad navigation shapes', () => {
    bad({ layout: 'x' });
    bad({ layout, pages: 'x' });
    bad({ layout, navigation: 'x' });
  });
  test('rejects unsafe nav URL', () => {
    bad({ layout, navigation: nav({ links: [link(1, { target: { kind: 'url', href: 'javascript:alert(1)' } })] }) });
  });
  test('rejects unsafe hero button URL on home and on a page', () => {
    const evil = { kind: 'url', href: 'java\tscript:alert(1)' };
    bad({ layout: heroWith({ buttonLink: evil }) });
    bad({ layout, pages: [page('p', 'a', heroWith({ buttonLink: evil }) as StoreComponent[])] });
  });
  test('rejects unknown block type', () => {
    bad({ layout: [{ id: 'x', type: 'NOPE', props: {}, position: 0 }] });
    bad({ layout, pages: [{ id: 'p', title: 'P', slug: 'p', components: [{ id: 'x', type: 'NOPE', props: {}, position: 0 }] }] });
  });
  test('exports the count limits', () => {
    expect([MAX_PAGES, MAX_BLOCKS, MAX_LINKS]).toEqual([20, 100, 12]);
  });
  test('rejects count limits', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => createComponent('TEXT_BLOCK', `b${i}`, i));
    expect(validateContent({ layout: many(100) }).ok).toBe(true);
    bad({ layout: many(101) });
    bad({ layout, pages: [page('p', 'p', many(101))] });
    const pages = (n: number) => Array.from({ length: n }, (_, i) => page(`p${i}`, `s${i}`));
    expect(validateContent({ layout, pages: pages(20) }).ok).toBe(true);
    bad({ layout, pages: pages(21) });
    const links = (n: number) => Array.from({ length: n }, (_, i) => link(i));
    expect(validateContent({ layout, navigation: nav({ links: links(12) }) }).ok).toBe(true);
    bad({ layout, navigation: nav({ links: links(13) }) });
  });
  test('rejects length limits', () => {
    bad({ layout, navigation: nav({ brand: long(41) }) });
    bad({ layout, navigation: nav({ links: [link(1, { label: long(41) })] }) });
    bad({ layout: heroWith({ buttonLabel: long(41) }) });
    bad({ layout, pages: [{ ...page('p', 'p'), title: long(121) }] });
    bad({ layout: heroWith({ title: long(121) }) });
    bad({ layout: [{ ...createComponent('TEXT_BLOCK', 't', 0), props: { heading: long(121), content: '' } }] });
    bad({ layout: [{ ...createComponent('PRODUCT_GRID', 't', 0), props: { heading: long(121), showSearch: true } }] });
    bad({ layout: [{ ...createComponent('CONTACT_FORM', 't', 0), props: { heading: long(121), intro: '' } }] });
    bad({ layout: heroWith({ subtitle: long(241) }) });
    bad({ layout: [{ ...createComponent('CONTACT_FORM', 't', 0), props: { heading: '', intro: long(241) } }] });
    bad({ layout: [{ ...createComponent('TEXT_BLOCK', 't', 0), props: { heading: '', content: long(5001) } }] });
    expect(
      validateContent({ layout: [{ ...createComponent('TEXT_BLOCK', 't', 0), props: { heading: '', content: long(5000) } }] }).ok,
    ).toBe(true);
  });
  test('rejects duplicate page ids, the home id, duplicate block ids and duplicate nav link ids', () => {
    const err = (input: Parameters<typeof validateContent>[0]) => {
      const r = validateContent(input);
      return r.ok ? null : r.error;
    };
    expect(err({ layout, pages: [page('a', 'a'), page('a', 'b')] })).toMatch(/duplicate page id/);
    expect(err({ layout, pages: [page(HOME_PAGE_ID, 'a')] })).toMatch(/page id "home" is reserved/);
    const b = (id: string) => createComponent('TEXT_BLOCK', id, 0);
    expect(err({ layout: [b('x'), b('x')] })).toMatch(/duplicate block id/);
    expect(err({ layout: [b('x')], pages: [page('p', 'p', [b('x')])] })).toMatch(/duplicate block id/);
    expect(err({ layout, pages: [page('p', 'p', [b('y')]), page('q', 'q', [b('y')])] })).toMatch(/duplicate block id/);
    expect(err({ layout, navigation: nav({ links: [link(1), link(1)] }) })).toMatch(/duplicate navigation link id/);
    expect(validateContent({ layout: [b('x')], pages: [page('p', 'p', [b('y')])], navigation: nav({ links: [link(1), link(2)] }) }).ok).toBe(true);
  });
  test('rejects duplicate and reserved slugs', () => {
    bad({ layout, pages: [page('a', 'same'), page('b', 'same')] });
    bad({ layout, pages: [page('a', 'preview')] });
  });
  test.each(['cart', 'checkout', 'order', 'orders'])('rejects a stored page whose slug is the shopper page address %s', (slug) => {
    bad({ layout, pages: [page('a', slug)] });
  });
});

describe('block layout', () => {
  const raw = (layout?: unknown) => ({
    id: 'b1',
    position: 0,
    type: 'TEXT_BLOCK',
    props: { heading: 'h', content: 'c' },
    ...(layout === undefined ? {} : { layout }),
  });
  const full = { span: 12, minHeight: 'auto', padding: 'default', background: null, corners: 'default' };

  test('a legacy payload gets no layout key and stays that way', () => {
    const out = normalizeComponents([raw(), createComponent('HERO', 'h', 1)]);
    for (const c of out) expect('layout' in c).toBe(false);
    expect(normalizeComponents(out).every((c) => !('layout' in c))).toBe(true);
  });
  test('an all-default layout is stripped', () => {
    expect('layout' in normalizeComponents([raw(full)])[0]).toBe(false);
  });
  test('a partial layout is filled with defaults', () => {
    expect(normalizeComponents([raw({ span: 6 })])[0].layout).toEqual({ ...full, span: 6 });
  });
  test('invalid fields fall back to the default for that field', () => {
    expect(normalizeComponents([raw({ span: 5, padding: 'none', minHeight: 'huge', background: 'red' })])[0].layout).toEqual({
      ...full,
      padding: 'none',
    });
    expect('layout' in normalizeComponents([raw({ span: 5, minHeight: 'huge', background: 'red' })])[0]).toBe(false);
    expect('layout' in normalizeComponents([raw('nope')])[0]).toBe(false);
  });
  test('normalizing twice changes nothing', () => {
    const once = normalizeComponents([raw({ span: 6, background: '#1A2B3C', corners: 'square' }), raw({ span: 5 })]);
    expect(normalizeComponents(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
  test('validateContent rejects invalid layout values and names the block', () => {
    for (const l of [{ span: 5 }, { background: 'red' }, { minHeight: 'huge' }, { padding: 'x' }, { corners: 'x' }]) {
      const r = validateContent({ layout: [raw(l)] });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/b1/);
    }
    const r2 = validateContent({ layout: [], pages: [{ id: 'p', title: 'P', slug: 'p', components: [raw({ span: 5 })] }] });
    expect(r2.ok).toBe(false);
  });
  test('validateContent accepts valid layouts', () => {
    expect(validateContent({ layout: [raw({ background: '#1a2b3c' })] }).ok).toBe(true);
    expect(validateContent({ layout: [raw({ background: null, span: 4, corners: 'rounded' })] }).ok).toBe(true);
    expect(validateContent({ layout: [raw()] }).ok).toBe(true);
  });
});

describe('product grid columns', () => {
  const grid = (columns?: unknown) => ({
    id: 'g1',
    position: 0,
    type: 'PRODUCT_GRID',
    props: columns === undefined ? { heading: 'H', showSearch: true } : { heading: 'H', showSearch: true, columns },
  });

  test('normalize keeps 2 to 5 and never writes a default', () => {
    for (const columns of [2, 3, 4, 5]) {
      const [c] = normalizeComponents([grid(columns)]);
      expect(c.type === 'PRODUCT_GRID' && c.props.columns).toBe(columns);
    }
    const [plain] = normalizeComponents([grid()]);
    expect(plain.props).toEqual({ heading: 'H', showSearch: true });
    expect('columns' in plain.props).toBe(false);
  });

  test('normalize drops a column count that is not allowed', () => {
    for (const columns of [6, 1, 0, '4', null, 4.5]) {
      const [c] = normalizeComponents([grid(columns)]);
      expect('columns' in c.props).toBe(false);
    }
  });

  test('validateContent rejects other column counts and names the block', () => {
    for (const columns of [6, 1, '4', null]) {
      const r = validateContent({ layout: [grid(columns)] });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/g1/);
    }
    const onPage = validateContent({ layout: [], pages: [{ id: 'p', title: 'P', slug: 'p', components: [grid(6)] }] });
    expect(onPage.ok).toBe(false);
  });

  test('validateContent accepts 2 to 5 and no column count', () => {
    for (const columns of [undefined, 2, 3, 4, 5]) {
      const r = validateContent({ layout: [grid(columns)] });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.layout).toEqual(normalizeComponents([grid(columns)]));
    }
  });
});

describe('image fields', () => {
  const img = (props: Record<string, unknown> = {}, id = 'i1') => ({
    id,
    position: 0,
    type: 'IMAGE',
    props: { imageUrl: '', alt: '', caption: '', aspect: 'auto', ...props },
  });
  const hero = (props: Record<string, unknown> = {}) => ({
    id: 'h1',
    position: 0,
    type: 'HERO',
    props: { title: 'T', subtitle: '', buttonLabel: '', buttonLink: null, align: 'center', ...props },
  });

  test('createComponent builds an empty IMAGE block', () => {
    expect(createComponent('IMAGE', 'x', 2)).toEqual({
      id: 'x',
      position: 2,
      type: 'IMAGE',
      props: { imageUrl: '', alt: '', caption: '', aspect: 'auto' },
    });
  });

  test('safeImageSrc accepts https and http addresses', () => {
    expect(safeImageSrc('https://img.example.com/a.png')).toBe('https://img.example.com/a.png');
    expect(safeImageSrc('  http://img.example.com/a.png ')).toBe('http://img.example.com/a.png');
  });

  test('safeImageSrc rejects everything else', () => {
    const long = `https://img.example.com/${'a'.repeat(2049 - 24)}`;
    expect(long.length).toBe(2049);
    for (const v of ['javascript:alert(1)', 'data:image/png;base64,AAA', 'mailto:a@b.co', '//img.example.com/a.png', '/a.png', 'https:evil.com', 'https:///x', 'http:/x', '', long]) {
      expect(safeImageSrc(v)).toBeNull();
    }
  });

  test('normalizeComponents keeps a hero imageUrl only when it is a non-empty string', () => {
    const [absent] = normalizeComponents([hero()]);
    expect('imageUrl' in absent.props).toBe(false);
    for (const imageUrl of ['', 5]) {
      const [c] = normalizeComponents([hero({ imageUrl })]);
      expect('imageUrl' in c.props).toBe(false);
    }
    const [kept] = normalizeComponents([hero({ imageUrl: 'https://i.example.com/a.png' })]);
    expect(kept.props).toMatchObject({ imageUrl: 'https://i.example.com/a.png' });
  });

  test("normalizeComponents fills a missing IMAGE block's props", () => {
    const [c] = normalizeComponents([{ id: 'i', type: 'IMAGE', props: { imageUrl: 'https://i.example.com/a.png', aspect: 'weird' } }]);
    expect(c.props).toEqual({ imageUrl: 'https://i.example.com/a.png', alt: '', caption: '', aspect: 'auto' });
    const [d] = normalizeComponents([{ id: 'i', type: 'IMAGE' }]);
    expect(d.props).toEqual({ imageUrl: '', alt: '', caption: '', aspect: 'auto' });
  });

  test('validateContent accepts an image block with an empty address and with a valid one', () => {
    expect(validateContent({ layout: [img()] }).ok).toBe(true);
    expect(validateContent({ layout: [img({ imageUrl: 'https://i.example.com/a.png', aspect: '16:9' })] }).ok).toBe(true);
    expect(validateContent({ layout: [hero({ imageUrl: 'https://i.example.com/a.png' })] }).ok).toBe(true);
  });

  test('validateContent rejects an unsafe image address', () => {
    expect(validateContent({ layout: [img({ imageUrl: 'javascript:alert(1)' })] })).toEqual({ ok: false, error: 'layout: image address is unsafe' });
    expect(validateContent({ layout: [hero({ imageUrl: 'javascript:alert(1)' })] })).toEqual({ ok: false, error: 'layout: hero image address is unsafe' });
  });

  test('validateContent rejects too-long alt, caption and address', () => {
    expect(validateContent({ layout: [img({ alt: 'a'.repeat(201) })] })).toEqual({ ok: false, error: 'layout: image alt text is too long' });
    expect(validateContent({ layout: [img({ caption: 'a'.repeat(201) })] })).toEqual({ ok: false, error: 'layout: image caption is too long' });
    const long = `https://img.example.com/${'a'.repeat(2049 - 24)}`;
    expect(validateContent({ layout: [img({ imageUrl: long })] })).toEqual({ ok: false, error: 'layout: image address is too long' });
    expect(validateContent({ layout: [hero({ imageUrl: long })] })).toEqual({ ok: false, error: 'layout: hero image address is too long' });
  });

  test('validateContent rejects an unknown aspect', () => {
    expect(validateContent({ layout: [img({ aspect: '2:1' })] })).toEqual({ ok: false, error: 'layout: block "i1" has an invalid aspect ratio' });
    expect(validateContent({ layout: [{ id: 'i1', position: 0, type: 'IMAGE', props: { imageUrl: '', alt: '', caption: '' } }] }).ok).toBe(true);
  });
});

test('slugify never returns products for a new page', () => {
  expect(slugify('Products', [])).toBe('products-2');
});

test('validateContent still accepts an existing page with slug "products"', () => {
  const page = { id: 'p1', title: 'Products', slug: 'products', components: [] };
  expect(validateContent({ layout: [], pages: [page] }).ok).toBe(true);
});

describe('button and divider fields', () => {
  const btn = (props: Record<string, unknown> = {}, id = 'b1') => ({
    id,
    position: 0,
    type: 'BUTTON',
    props: { label: 'Shop now', link: null, style: 'solid', size: 'md', align: 'center', ...props },
  });
  const div = (props: Record<string, unknown> = {}, id = 'd1') => ({
    id,
    position: 0,
    type: 'DIVIDER',
    props: { kind: 'line', height: 'md', ...props },
  });

  test('createComponent builds the default BUTTON and DIVIDER', () => {
    expect(createComponent('BUTTON', 'x', 1)).toEqual({
      id: 'x',
      position: 1,
      type: 'BUTTON',
      props: { label: 'Shop now', link: null, style: 'solid', size: 'md', align: 'center' },
    });
    expect(createComponent('DIVIDER', 'y', 2)).toEqual({ id: 'y', position: 2, type: 'DIVIDER', props: { kind: 'line', height: 'md' } });
  });

  test('normalizeComponents fills missing props with the defaults', () => {
    const [b, d] = normalizeComponents([{ id: 'b', type: 'BUTTON' }, { id: 'd', type: 'DIVIDER' }]);
    expect(b.props).toEqual({ label: 'Shop now', link: null, style: 'solid', size: 'md', align: 'center' });
    expect(d.props).toEqual({ kind: 'line', height: 'md' });
  });

  test('normalizeComponents repairs an unknown style, size, align, kind or height to the default', () => {
    const [b, d] = normalizeComponents([btn({ style: 'x', size: 'xl', align: 'justify' }), div({ kind: 'dots', height: 'huge' })]);
    expect(b.props).toEqual({ label: 'Shop now', link: null, style: 'solid', size: 'md', align: 'center' });
    expect(d.props).toEqual({ kind: 'line', height: 'md' });
  });

  test('normalizeComponents keeps valid choices and an empty label', () => {
    const [b, d] = normalizeComponents([btn({ label: '', style: 'outline', size: 'lg', align: 'right' }), div({ kind: 'space', height: 'lg' })]);
    expect(b.props).toEqual({ label: '', link: null, style: 'outline', size: 'lg', align: 'right' });
    expect(d.props).toEqual({ kind: 'space', height: 'lg' });
  });

  test('validateContent accepts valid buttons and dividers', () => {
    expect(validateContent({ layout: [btn({ link: { kind: 'url', href: 'https://shop.example.com' } }), div()] }).ok).toBe(true);
    expect(validateContent({ layout: [btn({ label: 'a'.repeat(40) })] }).ok).toBe(true);
  });

  test('validateContent rejects a label over MAX_LABEL', () => {
    expect(validateContent({ layout: [btn({ label: 'a'.repeat(41) })] })).toEqual({ ok: false, error: 'layout: button label is too long' });
  });

  test('validateContent rejects an unsafe address link', () => {
    expect(validateContent({ layout: [btn({ link: { kind: 'url', href: 'javascript:alert(1)' } })] })).toEqual({
      ok: false,
      error: 'layout: button link has an unsafe URL',
    });
  });

  test('validateContent rejects an over-long link address', () => {
    expect(validateContent({ layout: [btn({ link: { kind: 'url', href: 'https://example.com/' + 'a'.repeat(MAX_URL) } })] })).toEqual({
      ok: false,
      error: 'layout: button link address is too long',
    });
  });

  test('validateContent rejects an unknown style, size, align, kind or height', () => {
    expect(validateContent({ layout: [btn({ style: 'ghost' })] })).toEqual({ ok: false, error: 'layout: block "b1" has an invalid style' });
    expect(validateContent({ layout: [btn({ size: 'xl' })] })).toEqual({ ok: false, error: 'layout: block "b1" has an invalid size' });
    expect(validateContent({ layout: [btn({ align: 'justify' })] })).toEqual({ ok: false, error: 'layout: block "b1" has an invalid alignment' });
    expect(validateContent({ layout: [div({ kind: 'dots' })] })).toEqual({ ok: false, error: 'layout: block "d1" has an invalid kind' });
    expect(validateContent({ layout: [div({ height: 'huge' })] })).toEqual({ ok: false, error: 'layout: block "d1" has an invalid height' });
  });

  test('removePage clears a button link to the removed page', () => {
    const draft = {
      components: [btn({ link: { kind: 'page', pageId: 'p1' } })],
      pages: [{ id: 'p1', title: 'A', slug: 'a', components: [] }],
      navigation: null,
    } as unknown as Parameters<typeof removePage>[0];
    const out = removePage(draft, 'p1');
    const [b] = normalizeComponents(out.components);
    expect(b.type === 'BUTTON' && b.props.link).toBeNull();
  });
});

describe('feature strip, FAQ and testimonials fields', () => {
  const block = (type: string, props: Record<string, unknown>, id = 'x1') => ({ id, position: 0, type, props });
  const strip = (items: unknown, id = 'f1') => block('FEATURE_STRIP', { items }, id);
  const faq = (props: Record<string, unknown> = {}, id = 'q1') => block('FAQ', { heading: 'FAQ', items: [], ...props }, id);
  const tm = (props: Record<string, unknown> = {}, id = 't1') => block('TESTIMONIALS', { heading: 'Say', items: [], ...props }, id);
  const fItem = (id: string, extra: Record<string, unknown> = {}) => ({ id, icon: 'truck', title: 'T', text: 'x', ...extra });
  const qItem = (id: string, extra: Record<string, unknown> = {}) => ({ id, question: 'Q?', answer: 'A.', ...extra });
  const tItem = (id: string, extra: Record<string, unknown> = {}) => ({ id, quote: 'Great', name: 'Ann', place: 'Oslo', ...extra });
  const many = (n: number, make: (id: string) => unknown) => Array.from({ length: n }, (_, i) => make(`i${i}`));

  test('createComponent builds the defaults', () => {
    const s = createComponent('FEATURE_STRIP', 'x', 0);
    expect(s.type === 'FEATURE_STRIP' && s.props.items.map((i) => [i.icon, i.title])).toEqual([
      ['truck', 'Fast delivery'],
      ['rotate-ccw', 'Easy returns'],
      ['shield-check', 'Secure payments'],
    ]);
    expect(s.type === 'FEATURE_STRIP' && s.props.items.every((i) => i.id && i.text.length > 0)).toBe(true);
    expect(s.type === 'FEATURE_STRIP' && new Set(s.props.items.map((i) => i.id)).size).toBe(3);
    const f = createComponent('FAQ', 'x', 0);
    expect(f.type === 'FAQ' && f.props.heading).toBe('Frequently asked questions');
    expect(f.type === 'FAQ' && f.props.items).toHaveLength(2);
    expect(f.type === 'FAQ' && f.props.items.every((i) => i.id && i.question && i.answer)).toBe(true);
    const t = createComponent('TESTIMONIALS', 'x', 0);
    expect(t.type === 'TESTIMONIALS' && t.props.heading).toBe('What customers say');
    expect(t.type === 'TESTIMONIALS' && t.props.items).toHaveLength(2);
    expect(t.type === 'TESTIMONIALS' && t.props.items.every((i) => i.id && i.quote && i.name)).toBe(true);
  });

  test('normalizeComponents repairs a missing items list to [], an unknown icon to star, drops items without an id and unknown fields', () => {
    const [s, f, t] = normalizeComponents([
      block('FEATURE_STRIP', {}, 'f1'),
      block('FAQ', { items: 'no' }, 'q1'),
      block('TESTIMONIALS', { heading: 3 }, 't1'),
    ]);
    expect(s.props).toEqual({ items: [] });
    expect(f.props).toEqual({ heading: 'Frequently asked questions', items: [] });
    expect(t.props).toEqual({ heading: 'What customers say', items: [] });
    const [s2, f2, t2] = normalizeComponents([
      strip([fItem('a', { icon: 'rocket', extra: 1 }), { icon: 'tag', title: 'no id' }, 7, fItem('b', { text: 4 })]),
      faq({ items: [qItem('a', { junk: true }), { question: 'no id' }] }),
      tm({ items: [tItem('a', { junk: true }), null] }),
    ]);
    expect(s2.props).toEqual({
      items: [
        { id: 'a', icon: 'star', title: 'T', text: 'x' },
        { id: 'b', icon: 'truck', title: 'T', text: '' },
      ],
    });
    expect(f2.props).toEqual({ heading: 'FAQ', items: [{ id: 'a', question: 'Q?', answer: 'A.' }] });
    expect(t2.props).toEqual({ heading: 'Say', items: [{ id: 'a', quote: 'Great', name: 'Ann', place: 'Oslo' }] });
  });

  test('validateContent accepts valid blocks at the limits', () => {
    const ok = validateContent({
      layout: [
        strip(many(6, (id) => fItem(id, { title: 'a'.repeat(40), text: 'a'.repeat(160) })), 'f1'),
        faq({ heading: 'a'.repeat(120), items: many(12, (id) => qItem(id, { question: 'a'.repeat(120), answer: 'a'.repeat(1000) })) }),
        tm({ items: many(6, (id) => tItem(id, { quote: 'a'.repeat(400), name: 'a'.repeat(40), place: 'a'.repeat(40) })) }),
      ],
    });
    expect(ok.ok).toBe(true);
  });

  test('validateContent rejects more items than the limit', () => {
    expect(validateContent({ layout: [strip(many(7, fItem))] })).toEqual({ ok: false, error: 'layout: feature strip has more than 6 items' });
    expect(validateContent({ layout: [faq({ items: many(13, qItem) })] })).toEqual({ ok: false, error: 'layout: faq has more than 12 items' });
    expect(validateContent({ layout: [tm({ items: many(7, tItem) })] })).toEqual({ ok: false, error: 'layout: testimonials has more than 6 items' });
  });

  test('validateContent rejects duplicate item ids within a block but allows the same id in two blocks', () => {
    expect(validateContent({ layout: [faq({ items: [qItem('d'), qItem('d')] })] })).toEqual({ ok: false, error: 'layout: duplicate item id "d"' });
    expect(validateContent({ layout: [strip([fItem('d'), fItem('d')])] })).toEqual({ ok: false, error: 'layout: duplicate item id "d"' });
    expect(validateContent({ layout: [tm({ items: [tItem('d'), tItem('d')] })] })).toEqual({ ok: false, error: 'layout: duplicate item id "d"' });
    expect(validateContent({ layout: [faq({ items: [qItem('d')] }, 'q1'), tm({ items: [tItem('d')] }, 't1')] }).ok).toBe(true);
  });

  test('validateContent rejects over-long text with the exact message', () => {
    const long = (n: number) => 'a'.repeat(n + 1);
    const err = (b: unknown) => validateContent({ layout: [b] });
    expect(err(strip([fItem('a', { title: long(40) })]))).toEqual({ ok: false, error: 'layout: feature strip title is too long' });
    expect(err(strip([fItem('a', { text: long(160) })]))).toEqual({ ok: false, error: 'layout: feature strip text is too long' });
    expect(err(faq({ heading: long(120) }))).toEqual({ ok: false, error: 'layout: faq heading is too long' });
    expect(err(faq({ items: [qItem('a', { question: long(120) })] }))).toEqual({ ok: false, error: 'layout: faq question is too long' });
    expect(err(faq({ items: [qItem('a', { answer: long(1000) })] }))).toEqual({ ok: false, error: 'layout: faq answer is too long' });
    expect(err(tm({ heading: long(120) }))).toEqual({ ok: false, error: 'layout: testimonials heading is too long' });
    expect(err(tm({ items: [tItem('a', { quote: long(400) })] }))).toEqual({ ok: false, error: 'layout: testimonials quote is too long' });
    expect(err(tm({ items: [tItem('a', { name: long(40) })] }))).toEqual({ ok: false, error: 'layout: testimonials name is too long' });
    expect(err(tm({ items: [tItem('a', { place: long(40) })] }))).toEqual({ ok: false, error: 'layout: testimonials place is too long' });
  });

  test('validateContent rejects a non-array items and an unknown icon sent in the raw input', () => {
    expect(validateContent({ layout: [strip('nope')] })).toEqual({ ok: false, error: 'layout: block "f1" items must be a list' });
    expect(validateContent({ layout: [faq({ items: {} })] })).toEqual({ ok: false, error: 'layout: block "q1" items must be a list' });
    expect(validateContent({ layout: [tm({ items: 3 })] })).toEqual({ ok: false, error: 'layout: block "t1" items must be a list' });
    expect(validateContent({ layout: [strip([fItem('a', { icon: 'rocket' })])] })).toEqual({ ok: false, error: 'layout: block "f1" has an invalid icon' });
  });

  test('a stored page is checked the same way', () => {
    const page = { id: 'p1', title: 'About', slug: 'about', components: [faq({ items: many(13, qItem) })] };
    expect(validateContent({ layout: [], pages: [page] })).toEqual({ ok: false, error: 'page "About": faq has more than 12 items' });
  });
});

describe('notice banner fields', () => {
  const nb = (props: Record<string, unknown> = {}, id = 'n1') => ({
    id,
    position: 0,
    type: 'NOTICE_BANNER',
    props: { text: 'Free delivery on orders over 50 XLM', link: null, linkLabel: '', tone: 'promo', dismissible: true, ...props },
  });
  const DEFAULTS = { text: 'Free delivery on orders over 50 XLM', link: null, linkLabel: '', tone: 'promo', dismissible: true };

  test('createComponent builds the default NOTICE_BANNER', () => {
    expect(createComponent('NOTICE_BANNER', 'x', 1)).toEqual({ id: 'x', position: 1, type: 'NOTICE_BANNER', props: DEFAULTS });
  });

  test('normalizeComponents fills missing props with the defaults', () => {
    const [n] = normalizeComponents([{ id: 'n', type: 'NOTICE_BANNER' }]);
    expect(n.props).toEqual(DEFAULTS);
  });

  test('normalizeComponents repairs an unknown tone to promo and a non-boolean dismissible to true', () => {
    const [n] = normalizeComponents([nb({ tone: 'loud', dismissible: 'no' })]);
    expect(n.props).toEqual(DEFAULTS);
  });

  test('normalizeComponents keeps valid choices and empty text', () => {
    const [n] = normalizeComponents([nb({ text: '', tone: 'alert', dismissible: false, linkLabel: 'More' })]);
    expect(n.props).toEqual({ ...DEFAULTS, text: '', tone: 'alert', dismissible: false, linkLabel: 'More' });
  });

  test('validateContent accepts a valid banner at the limits', () => {
    expect(validateContent({ layout: [nb({ text: 'a'.repeat(240), linkLabel: 'b'.repeat(40), link: { kind: 'url', href: 'https://shop.example.com' } })] }).ok).toBe(true);
  });

  test('validateContent rejects over-long text and link label', () => {
    expect(validateContent({ layout: [nb({ text: 'a'.repeat(241) })] })).toEqual({ ok: false, error: 'layout: notice banner text is too long' });
    expect(validateContent({ layout: [nb({ linkLabel: 'a'.repeat(41) })] })).toEqual({ ok: false, error: 'layout: notice banner link label is too long' });
  });

  test('validateContent rejects an over-long link address', () => {
    expect(validateContent({ layout: [nb({ link: { kind: 'url', href: 'https://example.com/' + 'a'.repeat(MAX_URL) } })] })).toEqual({
      ok: false,
      error: 'layout: notice banner link address is too long',
    });
  });

  test('validateContent rejects an unsafe link and an unknown tone', () => {
    expect(validateContent({ layout: [nb({ link: { kind: 'url', href: 'javascript:alert(1)' } })] })).toEqual({
      ok: false,
      error: 'layout: notice banner link has an unsafe URL',
    });
    expect(validateContent({ layout: [nb({ tone: 'loud' })] })).toEqual({ ok: false, error: 'layout: block "n1" has an invalid tone' });
  });

  test('removePage clears a notice banner link to the removed page', () => {
    const draft = {
      components: [nb({ link: { kind: 'page', pageId: 'p1' } })],
      pages: [{ id: 'p1', title: 'A', slug: 'a', components: [] }],
      navigation: null,
    } as unknown as Parameters<typeof removePage>[0];
    const [n] = normalizeComponents(removePage(draft, 'p1').components);
    expect(n.type === 'NOTICE_BANNER' && n.props.link).toBeNull();
  });
});

describe('gallery fields', () => {
  const gi = (id: string, extra: Record<string, unknown> = {}) => ({ id, imageUrl: `https://images.example.com/${id}.png`, alt: `Alt ${id}`, ...extra });
  const gal = (props: Record<string, unknown> = {}, id = 'g1') => ({
    id,
    position: 0,
    type: 'GALLERY',
    props: { heading: '', images: [gi('a')], columns: 3, ...props },
  });

  test('createComponent builds the default GALLERY', () => {
    expect(createComponent('GALLERY', 'x', 1)).toEqual({ id: 'x', position: 1, type: 'GALLERY', props: { heading: '', images: [], columns: 3 } });
  });

  test('normalizeComponents repairs columns to 3, drops images without an id and unknown image fields', () => {
    const [g] = normalizeComponents([gal({ columns: 7, images: [gi('a', { extra: 1 }), { imageUrl: 'x' }, 'no', gi('')] })]);
    expect(g.props).toEqual({ heading: '', images: [gi('a')], columns: 3 });
    const [d] = normalizeComponents([{ id: 'g', type: 'GALLERY' }]);
    expect(d.props).toEqual({ heading: '', images: [], columns: 3 });
  });

  test('normalizeComponents keeps a valid column count', () => {
    for (const columns of [2, 3, 4]) expect(normalizeComponents([gal({ columns })])[0].props).toMatchObject({ columns });
  });

  test('validateContent accepts a gallery at the limits', () => {
    const images = Array.from({ length: 12 }, (_, i) => gi(`i${i}`, { alt: 'a'.repeat(200) }));
    expect(validateContent({ layout: [gal({ images })] }).ok).toBe(true);
    expect(validateContent({ layout: [gal({ images: [gi('a', { imageUrl: '' })] })] }).ok).toBe(true);
  });

  test('validateContent rejects an unsafe image address with the exact message', () => {
    for (const imageUrl of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'mailto:a@example.com']) {
      expect(validateContent({ layout: [gal({ images: [gi('a', { imageUrl })] })] })).toEqual({ ok: false, error: 'layout: gallery image address is unsafe' });
    }
  });

  test('validateContent rejects too many images, over-long text and an invalid column count', () => {
    const many = Array.from({ length: 13 }, (_, i) => gi(`i${i}`));
    expect(validateContent({ layout: [gal({ images: many })] })).toEqual({ ok: false, error: 'layout: gallery has more than 12 images' });
    expect(validateContent({ layout: [gal({ heading: 'a'.repeat(121) })] })).toEqual({ ok: false, error: 'layout: gallery heading is too long' });
    expect(validateContent({ layout: [gal({ images: [gi('a', { alt: 'a'.repeat(201) })] })] })).toEqual({ ok: false, error: 'layout: gallery alt text is too long' });
    expect(validateContent({ layout: [gal({ images: [gi('a', { imageUrl: `https://a.example.com/${'a'.repeat(2048)}` })] })] })).toEqual({
      ok: false,
      error: 'layout: gallery image address is too long',
    });
    expect(validateContent({ layout: [gal({ columns: 5 })] })).toEqual({ ok: false, error: 'layout: block "g1" has an invalid column count' });
    expect(validateContent({ layout: [gal({ images: 'nope' })] })).toEqual({ ok: false, error: 'layout: block "g1" images must be a list' });
  });

  test('validateContent rejects duplicate image ids', () => {
    expect(validateContent({ layout: [gal({ images: [gi('d'), gi('d')] })] })).toEqual({ ok: false, error: 'layout: duplicate item id "d"' });
  });
});

describe('footer fields', () => {
  const fl = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: `Link ${id}`, target: { kind: 'url', href: 'https://shop.example.com' }, ...extra });
  const fc = (id: string, links: unknown[] = [fl(`${id}-l`)], extra: Record<string, unknown> = {}) => ({ id, heading: `Col ${id}`, links, ...extra });
  const foot = (props: Record<string, unknown> = {}, id = 'f1') => ({
    id,
    position: 0,
    type: 'FOOTER',
    props: { columns: [fc('c1')], copyright: '', backToTop: true, ...props },
  });

  test('createComponent builds the default FOOTER with two example columns', () => {
    const c = createComponent('FOOTER', 'x', 1);
    expect(c.type).toBe('FOOTER');
    if (c.type !== 'FOOTER') return;
    expect(c.props.columns.map((col) => col.heading)).toEqual(['Shop', 'Help']);
    expect(c.props.copyright).toBe('');
    expect(c.props.backToTop).toBe(true);
    const ids = c.props.columns.flatMap((col) => [col.id, ...col.links.map((l) => l.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const col of c.props.columns) {
      expect(col.links.length).toBeGreaterThan(0);
      for (const l of col.links) expect(l.target).toEqual({ kind: 'page', pageId: HOME_PAGE_ID });
    }
    expect(validateContent({ layout: [c] }).ok).toBe(true);
  });

  test('normalizeComponents repairs missing fields and drops columns or links without an id', () => {
    const [d] = normalizeComponents([{ id: 'f', type: 'FOOTER' }]);
    expect(d.props).toEqual({ columns: [], copyright: '', backToTop: true });
    const [f] = normalizeComponents([
      foot({
        backToTop: 'yes',
        copyright: 4,
        columns: [fc('c1', [fl('a', { extra: 1 }), { label: 'x' }, fl('')]), { heading: 'no id', links: [] }, fc('')],
      }),
    ]);
    expect(f.props).toEqual({
      columns: [{ id: 'c1', heading: 'Col c1', links: [{ id: 'a', label: 'Link a', target: { kind: 'url', href: 'https://shop.example.com' } }] }],
      copyright: '',
      backToTop: true,
    });
  });

  test('normalizeComponents keeps backToTop false', () => {
    expect(normalizeComponents([foot({ backToTop: false, copyright: '(c) Shop' })])[0].props).toMatchObject({ backToTop: false, copyright: '(c) Shop' });
  });

  test('validateContent accepts a footer at the limits', () => {
    const columns = Array.from({ length: 4 }, (_, c) => fc(`c${c}`, Array.from({ length: 6 }, (_, l) => fl(`c${c}l${l}`, { label: 'a'.repeat(40) })), { heading: 'h'.repeat(40) }));
    expect(validateContent({ layout: [foot({ columns, copyright: 'c'.repeat(240) })] }).ok).toBe(true);
  });

  test('validateContent rejects too many columns or links, and over-long text', () => {
    const cols = (n: number) => Array.from({ length: n }, (_, i) => fc(`c${i}`));
    expect(validateContent({ layout: [foot({ columns: cols(5) })] })).toEqual({ ok: false, error: 'layout: footer has more than 4 columns' });
    const links = Array.from({ length: 7 }, (_, i) => fl(`l${i}`));
    expect(validateContent({ layout: [foot({ columns: [fc('c1', links)] })] })).toEqual({ ok: false, error: 'layout: footer has more than 6 links per column' });
    expect(validateContent({ layout: [foot({ copyright: 'c'.repeat(241) })] })).toEqual({ ok: false, error: 'layout: footer copyright is too long' });
    expect(validateContent({ layout: [foot({ columns: [fc('c1', [fl('a')], { heading: 'h'.repeat(41) })] })] })).toEqual({ ok: false, error: 'layout: footer heading is too long' });
    expect(validateContent({ layout: [foot({ columns: [fc('c1', [fl('a', { label: 'l'.repeat(41) })])] })] })).toEqual({ ok: false, error: 'layout: footer link label is too long' });
    expect(validateContent({ layout: [foot({ columns: 'x' })] })).toEqual({ ok: false, error: 'layout: block "f1" columns must be a list' });
    expect(validateContent({ layout: [foot({ columns: [{ id: 'c1', heading: 'h', links: 'x' }] })] })).toEqual({ ok: false, error: 'layout: block "f1" links must be a list' });
  });

  test('validateContent rejects an over-long footer link address', () => {
    const bad = fl('a', { target: { kind: 'url', href: 'https://example.com/' + 'a'.repeat(MAX_URL) } });
    expect(validateContent({ layout: [foot({ columns: [fc('c1', [bad])] })] })).toEqual({ ok: false, error: 'layout: footer link address is too long' });
  });

  test('validateContent rejects an unsafe footer link', () => {
    const bad = fl('a', { target: { kind: 'url', href: 'javascript:alert(1)' } });
    expect(validateContent({ layout: [foot({ columns: [fc('c1', [bad])] })] })).toEqual({ ok: false, error: 'layout: footer link has an unsafe URL' });
  });

  test('validateContent rejects duplicate ids across columns and links of one block', () => {
    const dup = 'dup';
    expect(validateContent({ layout: [foot({ columns: [fc('c1', [fl(dup)]), fc('c2', [fl(dup)])] })] })).toEqual({ ok: false, error: 'layout: duplicate item id "dup"' });
    expect(validateContent({ layout: [foot({ columns: [fc(dup, [fl(dup)])] })] })).toEqual({ ok: false, error: 'layout: duplicate item id "dup"' });
    expect(validateContent({ layout: [foot({ columns: [fc(dup, [])] }), foot({ columns: [fc(dup, [])] }, 'f2')] }).ok).toBe(true);
  });

  test('removePage drops footer links to the removed page, keeps others and the column', () => {
    const draft = {
      components: [
        foot({
          columns: [fc('c1', [fl('a', { target: { kind: 'page', pageId: 'p1' } }), fl('b', { target: { kind: 'page', pageId: 'p2' } }), fl('c')]), fc('c2', [fl('d', { target: { kind: 'page', pageId: 'p1' } })])],
        }),
      ],
      pages: [
        { id: 'p1', title: 'A', slug: 'a', components: [] },
        { id: 'p2', title: 'B', slug: 'b', components: [foot({ columns: [fc('c9', [fl('z', { target: { kind: 'page', pageId: 'p1' } })])] }, 'f9')] },
      ],
      navigation: null,
    } as unknown as Parameters<typeof removePage>[0];
    const out = removePage(draft, 'p1');
    const [f] = normalizeComponents(out.components);
    expect(f.type === 'FOOTER' && f.props.columns.map((c) => c.links.map((l) => l.id))).toEqual([['b', 'c'], []]);
    const [inner] = normalizeComponents(out.pages[0].components);
    expect(inner.type === 'FOOTER' && inner.props.columns[0].links).toEqual([]);
  });
});

describe('footer link targets', () => {
  const good = { id: 'ok', label: 'Fine', target: { kind: 'url', href: 'https://shop.example.com' } };
  const foot = (links: unknown[]) => ({
    id: 'f1',
    position: 0,
    type: 'FOOTER',
    props: { columns: [{ id: 'c1', heading: 'Col', links }], copyright: '', backToTop: true },
  });
  const MALFORMED: Array<[string, Record<string, unknown>]> = [
    ['missing', { id: 'bad', label: 'Returns' }],
    ['an unknown kind', { id: 'bad', label: 'Returns', target: { kind: 'bogus' } }],
    ['a non-string href', { id: 'bad', label: 'Returns', target: { kind: 'url', href: 5 } }],
    ['a non-string page id', { id: 'bad', label: 'Returns', target: { kind: 'page', pageId: 5 } }],
  ];

  test.each(MALFORMED)('a link with %s target is dropped by normalizeComponents, never turned into Home', (_name, bad) => {
    const [f] = normalizeComponents([foot([bad, good])]);
    expect(f.type === 'FOOTER' && f.props.columns[0].links).toEqual([good]);
  });

  test.each(MALFORMED)('a link with %s target is rejected by validateContent', (_name, bad) => {
    expect(validateContent({ layout: [foot([good, bad])] })).toEqual({ ok: false, error: 'layout: footer link has an invalid target' });
  });

  test('a valid link is untouched', () => {
    const page = { id: 'p', label: 'About', target: { kind: 'page', pageId: 'p1' } };
    const [f] = normalizeComponents([foot([good, page])]);
    expect(f.type === 'FOOTER' && f.props.columns[0].links).toEqual([good, page]);
    expect(validateContent({ layout: [foot([good, page])] }).ok).toBe(true);
  });
});

describe('product row fields', () => {
  const row = (props: Record<string, unknown> = {}, id = 'r1') => ({
    id,
    position: 0,
    type: 'PRODUCT_ROW',
    props: { heading: 'Featured products', source: 'all', productIds: [], limit: 8, showSeeAll: true, seeAllLabel: 'See all', ...props },
  });
  const propsOf = (raw: unknown) => {
    const [c] = normalizeComponents([raw]);
    return c.type === 'PRODUCT_ROW' ? c.props : null;
  };

  test('createComponent builds the default PRODUCT_ROW', () => {
    expect(createComponent('PRODUCT_ROW', 'x', 1)).toEqual({
      id: 'x',
      position: 1,
      type: 'PRODUCT_ROW',
      props: { heading: 'Featured products', source: 'all', productIds: [], limit: 8, showSeeAll: true, seeAllLabel: 'See all' },
    });
  });

  test('exports the limits', () => {
    expect(MAX_ROW_LIMIT).toBe(12);
    expect(MAX_PICKED).toBe(24);
  });

  test('a missing props object normalizes to the defaults', () => {
    expect(propsOf({ id: 'r', type: 'PRODUCT_ROW' })).toEqual(row().props);
  });

  test('normalize repairs an unknown source, non-array ids and a bad limit', () => {
    expect(propsOf(row({ source: 'random' }))?.source).toBe('all');
    expect(propsOf(row({ productIds: 'a' }))?.productIds).toEqual([]);
    expect(propsOf(row({ limit: 99 }))?.limit).toBe(12);
    expect(propsOf(row({ limit: 0 }))?.limit).toBe(1);
    expect(propsOf(row({ limit: -4 }))?.limit).toBe(1);
    expect(propsOf(row({ limit: 3.6 }))?.limit).toBe(4);
    expect(propsOf(row({ limit: 'x' }))?.limit).toBe(8);
  });

  test('normalize drops non-string and over-long ids and removes duplicates, keeping order', () => {
    expect(propsOf(row({ productIds: ['b', 7, null, 'a', 'b', '', 'c'.repeat(65), 'a'] }))?.productIds).toEqual(['b', 'a']);
  });

  test('normalize keeps valid choices', () => {
    expect(propsOf(row({ source: 'picked', productIds: ['z', 'y'], limit: 12, showSeeAll: false, seeAllLabel: '', heading: '' }))).toEqual({
      heading: '',
      source: 'picked',
      productIds: ['z', 'y'],
      limit: 12,
      showSeeAll: false,
      seeAllLabel: '',
    });
  });

  test('validateContent accepts a valid row, 24 ids and the limits', () => {
    const ids = Array.from({ length: 24 }, (_, i) => `p${i}`);
    expect(validateContent({ layout: [row({ source: 'picked', productIds: ids, limit: 12 })] }).ok).toBe(true);
    expect(validateContent({ layout: [row({ heading: 'a'.repeat(120), seeAllLabel: 'b'.repeat(40), limit: 1 })] }).ok).toBe(true);
    expect(validateContent({ layout: [row({ productIds: ['a'.repeat(64)] })] }).ok).toBe(true);
  });

  test('validateContent rejects more than 24 picked products', () => {
    const ids = Array.from({ length: 25 }, (_, i) => `p${i}`);
    expect(validateContent({ layout: [row({ source: 'picked', productIds: ids })] })).toEqual({
      ok: false,
      error: 'layout: product row has more than 24 picked products',
    });
  });

  test('validateContent rejects an over-long heading or label', () => {
    expect(validateContent({ layout: [row({ heading: 'a'.repeat(121) })] })).toEqual({ ok: false, error: 'layout: product row heading is too long' });
    expect(validateContent({ layout: [row({ seeAllLabel: 'a'.repeat(41) })] })).toEqual({ ok: false, error: 'layout: product row see all label is too long' });
  });

  test('validateContent rejects a limit outside 1 to 12 and an unknown source, read from the raw props', () => {
    expect(validateContent({ layout: [row({ limit: 0 })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid limit' });
    expect(validateContent({ layout: [row({ limit: 13 })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid limit' });
    expect(validateContent({ layout: [row({ limit: '5' })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid limit' });
    expect(validateContent({ layout: [row({ source: 'random' })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid source' });
  });

  test('validateContent rejects non-string and over-long ids and a non-array list', () => {
    expect(validateContent({ layout: [row({ productIds: ['a', 5] })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid product id' });
    expect(validateContent({ layout: [row({ productIds: 'a' })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid product id' });
    expect(validateContent({ layout: [row({ productIds: ['a'.repeat(65)] })] })).toEqual({ ok: false, error: 'layout: product row product id is too long' });
    expect(validateContent({ layout: [row({ productIds: ['a', ''] })] })).toEqual({ ok: false, error: 'layout: block "r1" has an invalid product id' });
  });
});

describe('promo rail fields', () => {
  const card = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    heading: `Card ${id}`,
    subline: '',
    imageUrl: '',
    finePrint: '',
    background: '#e0f2fe',
    link: null,
    ...extra,
  });
  const rail = (props: Record<string, unknown> = {}, id = 'pr1') => ({ id, position: 0, type: 'PROMO_RAIL', props: { heading: '', cards: [card('a')], ...props } });
  const propsOf = (raw: unknown) => {
    const [c] = normalizeComponents([raw]);
    return c.type === 'PROMO_RAIL' ? c.props : null;
  };

  test('createComponent builds the default PROMO_RAIL with three example cards', () => {
    const c = createComponent('PROMO_RAIL', 'x', 1);
    expect(c).toMatchObject({ id: 'x', position: 1, type: 'PROMO_RAIL' });
    if (c.type !== 'PROMO_RAIL') throw new Error('wrong type');
    expect(c.props.heading).toBe('');
    expect(c.props.cards.map((k) => k.heading)).toEqual(['New arrivals', 'Home essentials', 'Gift ideas']);
    expect(c.props.cards.map((k) => k.background)).toEqual(['#e0f2fe', '#fef3c7', '#dcfce7']);
    for (const k of c.props.cards) {
      expect(k.link).toBeNull();
      expect(k.imageUrl).toBe('');
      expect(k.id).not.toBe('');
      expect(k.subline).not.toBe('');
    }
    expect(new Set(c.props.cards.map((k) => k.id)).size).toBe(3);
    expect(validateContent({ layout: [c] }).ok).toBe(true);
  });

  test('exports the limit', () => {
    expect(MAX_PROMO_CARDS).toBe(8);
  });

  test('a missing props object normalizes to an empty rail', () => {
    expect(propsOf({ id: 'r', type: 'PROMO_RAIL' })).toEqual({ heading: '', cards: [] });
  });

  test('normalize repairs a missing list, drops cards without an id and a non-hex background', () => {
    expect(propsOf(rail({ cards: 'x' }))?.cards).toEqual([]);
    const cards = propsOf(rail({ cards: [card('a', { background: 'red' }), { heading: 'no id' }, card('', {}), card('b', { background: '#abc' }), card('c', { background: '#AABBCC' }), card('d', { background: 5 })] }))?.cards;
    expect(cards?.map((k) => [k.id, k.background])).toEqual([['a', null], ['b', null], ['c', '#aabbcc'], ['d', null]]);
  });

  test('normalize fills missing text with empty strings, keeps a valid link and drops a malformed one', () => {
    const cards = propsOf(rail({ cards: [{ id: 'a', link: { kind: 'page', pageId: 'p1' }, extra: 1 }, { id: 'b', link: { kind: 'bogus' } }] }))?.cards;
    expect(cards).toEqual([
      { id: 'a', heading: '', subline: '', imageUrl: '', finePrint: '', background: null, link: { kind: 'page', pageId: 'p1' } },
      { id: 'b', heading: '', subline: '', imageUrl: '', finePrint: '', background: null, link: null },
    ]);
  });

  test('validateContent accepts 8 cards and rejects 9', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => card(`c${i}`));
    expect(validateContent({ layout: [rail({ cards: many(8) })] }).ok).toBe(true);
    expect(validateContent({ layout: [rail({ cards: many(9) })] })).toEqual({ ok: false, error: 'layout: promo rail has more than 8 cards' });
  });

  test('validateContent rejects over-long fields with the exact messages', () => {
    expect(validateContent({ layout: [rail({ heading: 'a'.repeat(MAX_TITLE + 1) })] })).toEqual({ ok: false, error: 'layout: promo rail heading is too long' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { heading: 'a'.repeat(MAX_TITLE + 1) })] })] })).toEqual({ ok: false, error: 'layout: promo card heading is too long' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { subline: 'a'.repeat(MAX_SUBTITLE + 1) })] })] })).toEqual({ ok: false, error: 'layout: promo card subline is too long' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { finePrint: 'a'.repeat(MAX_SUBTITLE + 1) })] })] })).toEqual({ ok: false, error: 'layout: promo card fine print is too long' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { imageUrl: 'https://x.example.com/' + 'a'.repeat(MAX_URL) })] })] })).toEqual({ ok: false, error: 'layout: promo card image address is too long' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { heading: 'a'.repeat(MAX_TITLE), subline: 'a'.repeat(MAX_SUBTITLE), finePrint: 'a'.repeat(MAX_SUBTITLE) })] })] }).ok).toBe(true);
  });

  test('validateContent rejects an unsafe card image with the exact message', () => {
    for (const imageUrl of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'mailto:a@example.com']) {
      expect(validateContent({ layout: [rail({ cards: [card('a', { imageUrl })] })] })).toEqual({ ok: false, error: 'layout: promo card image address is unsafe' });
    }
    expect(validateContent({ layout: [rail({ cards: [card('a', { imageUrl: 'https://images.example.com/a.png' })] })] }).ok).toBe(true);
  });

  test('validateContent rejects an unsafe or over-long card link', () => {
    expect(validateContent({ layout: [rail({ cards: [card('a', { link: { kind: 'url', href: 'javascript:alert(1)' } })] })] })).toEqual({ ok: false, error: 'layout: promo card link has an unsafe URL' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { link: { kind: 'url', href: 'https://example.com/' + 'a'.repeat(MAX_URL) } })] })] })).toEqual({ ok: false, error: 'layout: promo card link address is too long' });
    expect(validateContent({ layout: [rail({ cards: [card('a', { link: { kind: 'url', href: 'https://example.com/ok' } })] })] }).ok).toBe(true);
  });

  test('validateContent rejects a background that is not #rrggbb, read from the raw props', () => {
    for (const background of ['red', '#abc', '#12345g', 5]) {
      expect(validateContent({ layout: [rail({ cards: [card('a', { background })] })] })).toEqual({ ok: false, error: 'layout: promo card has an invalid background' });
    }
  });

  test('validateContent rejects a cards value that is not a list and duplicate card ids', () => {
    expect(validateContent({ layout: [rail({ cards: 'x' })] })).toEqual({ ok: false, error: 'layout: block "pr1" cards must be a list' });
    expect(validateContent({ layout: [rail({ cards: [card('d'), card('d')] })] })).toEqual({ ok: false, error: 'layout: duplicate item id "d"' });
    expect(validateContent({ layout: [rail({ cards: [card('d')] }), rail({ cards: [card('d')] }, 'pr2')] }).ok).toBe(true);
  });

  test('removePage clears card links to the removed page, keeping the cards and other links', () => {
    const mk = (id: string) => ({
      id,
      position: 0,
      type: 'PROMO_RAIL',
      props: {
        heading: '',
        cards: [card('a', { link: { kind: 'page', pageId: 'p1' } }), card('b', { link: { kind: 'page', pageId: 'p2' } }), card('c', { link: { kind: 'url', href: 'https://example.com' } }), card('d')],
      },
    });
    const draft = {
      components: [mk('r1')],
      pages: [
        { id: 'p1', title: 'A', slug: 'a', components: [] },
        { id: 'p2', title: 'B', slug: 'b', components: [mk('r2')] },
      ],
      navigation: null,
    } as unknown as Parameters<typeof removePage>[0];
    const out = removePage(draft, 'p1');
    const links = (cs: StoreComponent[]) => {
      const [c] = normalizeComponents(cs);
      return c.type === 'PROMO_RAIL' ? c.props.cards.map((k) => [k.id, k.link]) : null;
    };
    const expected = [['a', null], ['b', { kind: 'page', pageId: 'p2' }], ['c', { kind: 'url', href: 'https://example.com' }], ['d', null]];
    expect(links(out.components)).toEqual(expected);
    expect(links(out.pages[0].components)).toEqual(expected);
    // The original draft is not changed.
    expect(links(draft.components)?.[0]).toEqual(['a', { kind: 'page', pageId: 'p1' }]);
  });
});

describe('newsletter fields', () => {
  const DEFAULTS = { heading: 'Stay in the loop', intro: 'Get news about new products and offers.', buttonLabel: 'Subscribe', successMessage: 'Thanks for subscribing!' };
  const block = (props: Record<string, unknown> = {}) => ({ id: 'n1', position: 0, type: 'NEWSLETTER', props: { ...DEFAULTS, ...props } });
  const propsOf = (raw: unknown) => {
    const [c] = normalizeComponents([raw]);
    return c.type === 'NEWSLETTER' ? c.props : null;
  };

  test('createComponent builds the default NEWSLETTER', () => {
    const c = createComponent('NEWSLETTER', 'x', 2);
    expect(c).toEqual({ id: 'x', position: 2, type: 'NEWSLETTER', props: DEFAULTS });
    expect(validateContent({ layout: [c] }).ok).toBe(true);
  });

  test('normalize repairs a missing props object and missing or non-text fields to the defaults', () => {
    expect(propsOf({ id: 'n', type: 'NEWSLETTER' })).toEqual(DEFAULTS);
    expect(propsOf({ id: 'n', type: 'NEWSLETTER', props: { heading: 5, intro: null, buttonLabel: ['x'], successMessage: {} } })).toEqual(DEFAULTS);
    expect(propsOf({ id: 'n', type: 'NEWSLETTER', props: { heading: 'News', extra: 1 } })).toEqual({ ...DEFAULTS, heading: 'News' });
  });

  test('normalize keeps text the owner cleared', () => {
    expect(propsOf(block({ heading: '', intro: '' }))).toEqual({ ...DEFAULTS, heading: '', intro: '' });
  });

  test('validateContent rejects over-long fields with the exact messages', () => {
    expect(validateContent({ layout: [block({ heading: 'a'.repeat(MAX_TITLE + 1) })] })).toEqual({ ok: false, error: 'layout: newsletter heading is too long' });
    expect(validateContent({ layout: [block({ intro: 'a'.repeat(MAX_SUBTITLE + 1) })] })).toEqual({ ok: false, error: 'layout: newsletter intro is too long' });
    expect(validateContent({ layout: [block({ buttonLabel: 'a'.repeat(MAX_LABEL + 1) })] })).toEqual({ ok: false, error: 'layout: newsletter button label is too long' });
    expect(validateContent({ layout: [block({ successMessage: 'a'.repeat(MAX_SUBTITLE + 1) })] })).toEqual({ ok: false, error: 'layout: newsletter success message is too long' });
    expect(
      validateContent({ layout: [block({ heading: 'a'.repeat(MAX_TITLE), intro: 'a'.repeat(MAX_SUBTITLE), buttonLabel: 'a'.repeat(MAX_LABEL), successMessage: 'a'.repeat(MAX_SUBTITLE) })] }).ok,
    ).toBe(true);
  });

  test('validateContent accepts a newsletter on an extra page', () => {
    expect(validateContent({ layout: [], pages: [{ id: 'p1', title: 'News', slug: 'news', components: [block()] }] }).ok).toBe(true);
  });
});

describe('bundled media folder', () => {
  const heroWith = (imageUrl: string) =>
    ({ id: 'h', position: 0, type: 'HERO', props: { title: 'T', subtitle: '', buttonLabel: 'Go', buttonLink: null, align: 'center', imageUrl } }) as StoreComponent;
  const galleryWith = (imageUrl: string) =>
    ({ id: 'g', position: 0, type: 'GALLERY', props: { heading: '', columns: 3, images: [{ id: 'i1', imageUrl, alt: 'a' }] } }) as StoreComponent;
  const railWith = (imageUrl: string) =>
    ({
      id: 'r',
      position: 0,
      type: 'PROMO_RAIL',
      props: { heading: '', cards: [{ id: 'c1', heading: 'C', subline: '', imageUrl, finePrint: '', background: '#e0f2fe', link: null }] },
    }) as StoreComponent;

  test('accepts /media/clothing/hero.svg', () => {
    expect(safeImageSrc('/media/clothing/hero.svg')).toBe('/media/clothing/hero.svg');
    expect(isBundledMediaPath('/media/clothing/hero.svg')).toBe(true);
  });

  test('accepts /media/retail/product-3.svg', () => {
    expect(safeImageSrc('/media/retail/product-3.svg')).toBe('/media/retail/product-3.svg');
  });

  const hostile: [string, string][] = [
    ['dot-dot segment', '/media/../x.svg'],
    ['encoded dot-dot', '/media/%2e%2e/x.svg'],
    ['protocol-relative', '//evil.test/media/a.svg'],
    ['sibling folder', '/mediax/a.svg'],
    ['query', '/media/a.svg?x=1'],
    ['fragment', '/media/a.svg#f'],
    ['backslash', '/media\\a.svg'],
    ['leading space', ' /media/a.svg'],
    ['trailing space', '/media/a.svg '],
    ['not svg', '/media/a.png'],
    ['no file', '/media/'],
    ['empty name', '/media/.svg'],
    ['uppercase folder', '/MEDIA/a.svg'],
    ['uppercase name', '/media/A.svg'],
    ['extra dot', '/media/a.b.svg'],
    ['empty segment', '/media//a.svg'],
  ];
  for (const [name, path] of hostile) {
    test(`refuses ${name}: ${JSON.stringify(path)}`, () => {
      expect(isBundledMediaPath(path)).toBe(false);
      expect(safeImageSrc(path)).toBeNull();
    });
  }

  test('a bundled path longer than MAX_URL is refused', () => {
    const long = `/media/${'a'.repeat(MAX_URL)}.svg`;
    expect(long.length).toBeGreaterThan(MAX_URL);
    expect(safeImageSrc(long)).toBeNull();
    const exact = `/media/${'a'.repeat(MAX_URL - '/media/.svg'.length)}.svg`;
    expect(exact.length).toBe(MAX_URL);
    expect(safeImageSrc(exact)).toBe(exact);
  });

  test('still refuses javascript: and data: addresses', () => {
    expect(safeImageSrc('javascript:alert(1)')).toBeNull();
    expect(safeImageSrc('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>')).toBeNull();
  });

  test('safeHref still refuses a bundled path', () => {
    expect(safeHref('/media/a.svg')).toBeNull();
  });

  test('a Gallery, Hero and Promo card with a bundled path validate', () => {
    const p = '/media/clothing/hero.svg';
    expect(validateContent({ layout: [heroWith(p)] }).ok).toBe(true);
    expect(validateContent({ layout: [galleryWith(p)] }).ok).toBe(true);
    expect(validateContent({ layout: [railWith(p)] }).ok).toBe(true);
  });

  test('a hostile bundled path is reported unsafe with the existing messages', () => {
    const p = '/media/../x.svg';
    expect(validateContent({ layout: [heroWith(p)] })).toEqual({ ok: false, error: 'layout: hero image address is unsafe' });
    expect(validateContent({ layout: [galleryWith(p)] })).toEqual({ ok: false, error: 'layout: gallery image address is unsafe' });
    expect(validateContent({ layout: [railWith(p)] })).toEqual({ ok: false, error: 'layout: promo card image address is unsafe' });
  });
});

describe('product grid collection settings', () => {
  const grid = (props: Record<string, unknown>) => {
    const [c] = normalizeComponents([{ id: 'g', position: 0, type: 'PRODUCT_GRID', props: { heading: '', showSearch: true, ...props } }]);
    return c.type === 'PRODUCT_GRID' ? c.props : null;
  };
  test('legacy snapshots gain no keys', () => {
    expect(grid({})).toEqual({ heading: '', showSearch: true });
  });
  test('valid settings round-trip and malformed ones are dropped', () => {
    expect(grid({ source: 'category', category: ' Mugs ', sort: 'newest', limit: 24 })).toEqual({ heading: '', showSearch: true, source: 'category', category: 'Mugs', sort: 'newest', limit: 24 });
    expect(grid({ source: 'x', sort: 'y', limit: 99, category: 5 })).toEqual({ heading: '', showSearch: true });
  });
});


test('validates an additional hero slide with the same image rules as the first slide', () => {
  const block = createComponent('HERO', 'h', 0);
  const layout = [{ ...block, props: { ...block.props, slides: [{ id: 's1', title: 'Spring', imageUrl: 'javascript:bad' }] } }];
  expect(validateContent({ layout })).toEqual({ ok: false, error: 'layout: hero image address is unsafe' });
});

test('validates a shared footer before saving it outside a page block', () => {
  expect(validateStorefrontSettings({ sharedFooter: { copyright: 'Cedar', columns: [] } })).toBeNull();
  expect(validateStorefrontSettings({ sharedFooter: { columns: [{ id: 'c1', links: 'bad' }] } }))
    .toBe('Shared footer links must be a list');
});

test('limits the store name like the navigation brand it replaces', () => {
  expect(validateStorefrontSettings({ brandName: 'Cedar & Co' })).toBeNull();
  expect(validateStorefrontSettings({ brandName: 'x'.repeat(MAX_LABEL) })).toBeNull();
  expect(validateStorefrontSettings({ brandName: 'x'.repeat(MAX_LABEL + 1) })).toBe('Store name is invalid or too long.');
  expect(validateStorefrontSettings({ brandName: 42 })).toBe('Store name is invalid or too long.');
});

test('removing a page clears links to it from the shared footer and hero slides', () => {
  const block = createComponent('HERO', 'h', 0);
  if (block.type !== 'HERO') throw new Error('Expected hero');
  const target = { kind: 'page', pageId: 'about' } as const;
  const draft: StoreDraft = {
    components: [{ ...block, props: { ...block.props, slides: [{ id: 's1', title: 'About', subtitle: '', buttonLabel: 'Read more', buttonLink: target }] } }],
    theme: {
      ...THEME_PRESETS[0].theme,
      sharedFooter: { columns: [{ id: 'c1', heading: 'Information', links: [{ id: 'l1', label: 'About', target }] }], copyright: '', backToTop: false },
    },
    pages: [{ id: 'about', title: 'About', slug: 'about', components: [] }],
    navigation: null,
  };
  const next = removePage(draft, 'about');
  expect(next.theme.sharedFooter?.columns[0].links).toEqual([]);
  expect(next.components[0].props).toHaveProperty('slides.0.buttonLink', null);
});
