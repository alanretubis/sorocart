import { LIBRARY, LIBRARY_GROUPS, filterLibrary, libraryEntry } from '../componentLibrary';
import type { ComponentType } from '@/types/store';

describe('componentLibrary', () => {
  it("LIBRARY has one entry per palette block with today's names and labels", () => {
    expect(LIBRARY.map(({ type, name, label }) => ({ type, name, label }))).toEqual([
      { type: 'HERO', name: 'Hero', label: 'Add Hero' },
      { type: 'BUTTON', name: 'Button', label: 'Add Button' },
      { type: 'NOTICE_BANNER', name: 'Notice Banner', label: 'Add Notice Banner' },
      { type: 'PROMO_RAIL', name: 'Promo Rail', label: 'Add Promo Rail' },
      { type: 'PRODUCT_GRID', name: 'Product Grid', label: 'Add Product Grid' },
      { type: 'PRODUCT_ROW', name: 'Product Row', label: 'Add Product Row' },
      { type: 'TEXT_BLOCK', name: 'Text Block', label: 'Add Text Block' },
      { type: 'FEATURE_STRIP', name: 'Feature Strip', label: 'Add Feature Strip' },
      { type: 'FAQ', name: 'FAQ', label: 'Add FAQ' },
      { type: 'TESTIMONIALS', name: 'Testimonials', label: 'Add Testimonials' },
      { type: 'IMAGE', name: 'Image', label: 'Add Image' },
      { type: 'GALLERY', name: 'Image Gallery', label: 'Add Image Gallery' },
      { type: 'DIVIDER', name: 'Divider', label: 'Add Divider' },
      { type: 'FOOTER', name: 'Footer', label: 'Add Footer' },
      { type: 'CONTACT_FORM', name: 'Contact Form', label: 'Add Contact Form' },
      { type: 'NEWSLETTER', name: 'Newsletter', label: 'Add Newsletter' },
    ]);
  });

  it("every entry's group is in LIBRARY_GROUPS", () => {
    const ids = LIBRARY_GROUPS.map((g) => g.id);
    expect(ids).toEqual(['banners', 'products', 'content', 'media', 'forms', 'page']);
    LIBRARY.forEach((e) => expect(ids).toContain(e.group));
  });

  it('filterLibrary("") returns every entry in order', () => {
    expect(filterLibrary('')).toEqual([...LIBRARY]);
  });

  it('filterLibrary matches name, description and keywords, ignoring case and surrounding spaces', () => {
    expect(filterLibrary(' IMAGE ').map((e) => e.type)).toContain('IMAGE');
    expect(filterLibrary('photo').map((e) => e.type)).toContain('IMAGE');
  });

  it('filterLibrary matches a description-only query and excludes entries that do not match', () => {
    // "visitors" appears only in the Contact Form description.
    const types = filterLibrary('visitors').map((e) => e.type);
    expect(types).toEqual(['CONTACT_FORM']);
    expect(filterLibrary('photo').map((e) => e.type)).not.toContain('HERO');
  });

  it('every ComponentType has a LIBRARY entry', () => {
    // Adding a ComponentType makes this Record fail to compile until it is listed here.
    const REQUIRED: Record<ComponentType, true> = {
      HERO: true,
      PRODUCT_GRID: true,
      TEXT_BLOCK: true,
      CONTACT_FORM: true,
      IMAGE: true,
      BUTTON: true,
      DIVIDER: true,
      NOTICE_BANNER: true,
      FEATURE_STRIP: true,
      FAQ: true,
      TESTIMONIALS: true,
      GALLERY: true,
      FOOTER: true,
      PRODUCT_ROW: true,
      PROMO_RAIL: true,
      NEWSLETTER: true,
    };
    expect([...LIBRARY.map((e) => e.type)].sort()).toEqual(Object.keys(REQUIRED).sort());
  });

  it('Button is in banners and Divider in page, found by their keywords', () => {
    expect(libraryEntry('BUTTON').group).toBe('banners');
    expect(libraryEntry('DIVIDER').group).toBe('page');
    expect(filterLibrary('call to action').map((e) => e.type)).toEqual(['BUTTON']);
    expect(filterLibrary('cta').map((e) => e.type)).toContain('BUTTON');
    expect(filterLibrary('spacer').map((e) => e.type)).toEqual(['DIVIDER']);
    expect(filterLibrary('separator').map((e) => e.type)).toEqual(['DIVIDER']);
  });

  it('Feature Strip, FAQ and Testimonials are in content, found by their keywords', () => {
    for (const t of ['FEATURE_STRIP', 'FAQ', 'TESTIMONIALS'] as const) expect(libraryEntry(t).group).toBe('content');
    expect(filterLibrary('delivery').map((e) => e.type)).toContain('FEATURE_STRIP');
    expect(filterLibrary('returns').map((e) => e.type)).toContain('FEATURE_STRIP');
    expect(filterLibrary('benefits').map((e) => e.type)).toEqual(['FEATURE_STRIP']);
    expect(filterLibrary('questions').map((e) => e.type)).toContain('FAQ');
    expect(filterLibrary('help').map((e) => e.type)).toContain('FAQ');
    expect(filterLibrary('reviews').map((e) => e.type)).toContain('TESTIMONIALS');
    expect(filterLibrary('quotes').map((e) => e.type)).toContain('TESTIMONIALS');
  });

  it('Notice Banner is in banners, found by its keywords', () => {
    expect(libraryEntry('NOTICE_BANNER').group).toBe('banners');
    for (const k of ['announcement', 'sale', 'promo', 'alert', 'notice'])
      expect(filterLibrary(k).map((e) => e.type)).toContain('NOTICE_BANNER');
  });

  it('Image Gallery is in media and Footer in page, found by their keywords', () => {
    expect(libraryEntry('GALLERY').group).toBe('media');
    expect(libraryEntry('FOOTER').group).toBe('page');
    for (const k of ['photos', 'pictures', 'grid']) expect(filterLibrary(k).map((e) => e.type)).toContain('GALLERY');
    for (const k of ['links', 'bottom', 'copyright']) expect(filterLibrary(k).map((e) => e.type)).toContain('FOOTER');
  });

  it('Product Row is in products, found by its keywords', () => {
    expect(libraryEntry('PRODUCT_ROW').group).toBe('products');
    for (const k of ['featured', 'carousel', 'scroll', 'slider', 'deals']) expect(filterLibrary(k).map((e) => e.type)).toContain('PRODUCT_ROW');
  });

  it('Promo Rail is in banners, found by its keywords', () => {
    expect(libraryEntry('PROMO_RAIL').group).toBe('banners');
    for (const k of ['cards', 'carousel', 'promotions', 'slider', 'deals']) expect(filterLibrary(k).map((e) => e.type)).toContain('PROMO_RAIL');
  });

  it('Newsletter is in forms, found by its keywords', () => {
    expect(libraryEntry('NEWSLETTER').group).toBe('forms');
    for (const k of ['email', 'subscribe', 'mailing list', 'signup']) expect(filterLibrary(k).map((e) => e.type)).toContain('NEWSLETTER');
  });

  it('no two entries share a type', () => {
    const types = LIBRARY.map((e) => e.type);
    expect(new Set(types).size).toBe(types.length);
  });

  it('filterLibrary returns [] for no match', () => {
    expect(filterLibrary('zzzz-no-such-block')).toEqual([]);
  });

  it('libraryEntry throws for a type with no entry', () => {
    expect(() => libraryEntry('NOPE' as ComponentType)).toThrow();
    expect(libraryEntry('HERO').name).toBe('Hero');
  });
});
