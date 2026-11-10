import { LIBRARY, LIBRARY_GROUPS, filterLibrary, libraryEntry } from '../componentLibrary';
import type { ComponentType } from '@/types/store';

describe('componentLibrary', () => {
  it("LIBRARY has one entry per palette block with today's names and labels", () => {
    expect(LIBRARY.map(({ type, name, label }) => ({ type, name, label }))).toEqual([
      { type: 'HERO', name: 'Hero', label: 'Add Hero' },
      { type: 'BUTTON', name: 'Button', label: 'Add Button' },
      { type: 'PRODUCT_GRID', name: 'Product Grid', label: 'Add Product Grid' },
      { type: 'TEXT_BLOCK', name: 'Text Block', label: 'Add Text Block' },
      { type: 'IMAGE', name: 'Image', label: 'Add Image' },
      { type: 'DIVIDER', name: 'Divider', label: 'Add Divider' },
      { type: 'CONTACT_FORM', name: 'Contact Form', label: 'Add Contact Form' },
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
