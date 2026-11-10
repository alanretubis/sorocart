import { LIBRARY, LIBRARY_GROUPS, filterLibrary, libraryEntry } from '../componentLibrary';
import type { ComponentType } from '@/types/store';

describe('componentLibrary', () => {
  it("LIBRARY has one entry per palette block with today's names and labels", () => {
    expect(LIBRARY.map(({ type, name, label }) => ({ type, name, label }))).toEqual([
      { type: 'HERO', name: 'Hero', label: 'Add Hero' },
      { type: 'PRODUCT_GRID', name: 'Product Grid', label: 'Add Product Grid' },
      { type: 'TEXT_BLOCK', name: 'Text Block', label: 'Add Text Block' },
      { type: 'IMAGE', name: 'Image', label: 'Add Image' },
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

  it('filterLibrary returns [] for no match', () => {
    expect(filterLibrary('zzzz-no-such-block')).toEqual([]);
  });

  it('libraryEntry throws for a type with no entry', () => {
    expect(() => libraryEntry('NOPE' as ComponentType)).toThrow();
    expect(libraryEntry('HERO').name).toBe('Hero');
  });
});
