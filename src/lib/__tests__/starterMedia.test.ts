/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { MEDIA_ICONS, MEDIA_COLLECTION_LABELS, SELECTABLE_STARTER_IMAGES, STARTER_MEDIA, productIcon, promoIcon } from '../starterMedia';
import { renderStarterMedia } from '../starterMediaArt';
import { isBundledMediaPath } from '../storeContent';

const ROOT = path.resolve(__dirname, '../../..');
const MEDIA_DIR = path.join(ROOT, 'public', 'media');

function catalogPaths(): string[] {
  return Object.values(STARTER_MEDIA).flatMap((set) => [
    set.hero,
    ...set.promos,
    ...set.products,
    set.thumb,
  ]);
}

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

// '/media/retail/hero.svg' -> 'public/media/retail/hero.svg'
const toPublic = (src: string): string => `public${src}`;

describe('starter media catalogue', () => {
  it('offers exactly the 65 hero, promo and product pictures with unique labels and ids', () => {
    expect(SELECTABLE_STARTER_IMAGES).toHaveLength(65);
    for (const field of ['id', 'path', 'label'] as const) {
      expect(new Set(SELECTABLE_STARTER_IMAGES.map((item) => item[field])).size).toBe(65);
    }
    const expected = Object.values(STARTER_MEDIA).flatMap((set) => [set.hero, ...set.promos, ...set.products]);
    expect(SELECTABLE_STARTER_IMAGES.map((item) => item.path).sort()).toEqual(expected.sort());
    for (const item of SELECTABLE_STARTER_IMAGES) {
      expect(isBundledMediaPath(item.path)).toBe(true);
      expect(fs.existsSync(path.join(ROOT, toPublic(item.path)))).toBe(true);
      expect(item.path).not.toContain('thumb');
      const set = STARTER_MEDIA[item.collection];
      const index = item.kind === 'promo' ? set.promos.indexOf(item.path) : set.products.indexOf(item.path);
      const icon = item.kind === 'hero' ? MEDIA_ICONS[item.collection][0] : item.kind === 'promo' ? promoIcon(item.collection, index) : productIcon(item.collection, index);
      expect(item.label).toBe(`${MEDIA_COLLECTION_LABELS[item.collection]} — ${item.kind}${item.kind === 'hero' ? '' : ` ${index + 1}`} — ${icon}`);
    }
  });
  it('covers every template except blank', () => {
    expect(Object.keys(STARTER_MEDIA).sort()).toEqual(
      ['clothing', 'cosmetics', 'marketplace', 'retail', 'sports'],
    );
  });

  it('each template has 1 hero, 4 promos, 8 products and a thumbnail', () => {
    for (const [id, set] of Object.entries(STARTER_MEDIA)) {
      expect(set.hero).toBe(`/media/${id}/hero.svg`);
      expect(set.promos).toHaveLength(4);
      expect(set.products).toHaveLength(8);
      expect(set.thumb).toBe(`/media/${id}/thumb.svg`);
      for (const src of [...set.promos, ...set.products]) {
        expect(src.startsWith(`/media/${id}/`)).toBe(true);
      }
    }
  });

  it('has no duplicated paths', () => {
    const paths = catalogPaths();
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('every path passes isBundledMediaPath', () => {
    for (const src of catalogPaths()) expect(isBundledMediaPath(src)).toBe(true);
  });

  it('every path in STARTER_MEDIA is produced by renderStarterMedia, and nothing else is', () => {
    const rendered = Object.keys(renderStarterMedia(MEDIA_ICONS, promoIcon)).sort();
    expect(rendered).toEqual(catalogPaths().map(toPublic).sort());
  });

  it('renderStarterMedia is deterministic', () => {
    expect(renderStarterMedia(MEDIA_ICONS, promoIcon)).toEqual(renderStarterMedia(MEDIA_ICONS, promoIcon));
  });
});

describe('starter media files', () => {
  const rendered = renderStarterMedia(MEDIA_ICONS, promoIcon);

  it('every committed file under public/media equals the generator output', () => {
    const onDisk = filesUnder(MEDIA_DIR)
      .map((full) => path.relative(ROOT, full).split(path.sep).join('/'))
      .filter((rel) => rel !== 'public/media/README.md')
      .sort();
    expect(onDisk).toEqual(Object.keys(rendered).sort());
    for (const rel of onDisk) {
      expect(fs.readFileSync(path.join(ROOT, rel), 'utf8')).toBe(rendered[rel]);
    }
  });

  it('public/media has a README', () => {
    expect(fs.existsSync(path.join(MEDIA_DIR, 'README.md'))).toBe(true);
  });

  it('every file is valid, safe SVG', () => {
    const entries = Object.entries(rendered);
    expect(entries.length).toBeGreaterThan(0);
    for (const [rel, svg] of entries) {
      expect(rel.endsWith('.svg')).toBe(true);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
      expect(svg).toMatch(/<svg[^>]*\sviewBox="0 0 \d+ \d+"/);
      expect(svg).not.toMatch(/<script/i);
      expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg).not.toMatch(/href\s*=/i);
      // No links, references to other content, animation or embedded data.
      expect(svg).not.toMatch(/<a[\s>]/i);
      expect(svg).not.toMatch(/<use[\s>/]/i);
      expect(svg).not.toMatch(/<animate/i);
      expect(svg).not.toMatch(/<set[\s>/]/i);
      expect(svg).not.toMatch(/data:/i);
      expect(svg).not.toMatch(/url\(\s*['"]?\s*(https?:|\/\/|data:)/i);
      expect(svg).not.toMatch(/foreignObject/i);
      expect(svg).not.toMatch(/<image/i);
      expect(svg).not.toMatch(/<style/i);
      expect(svg).not.toMatch(/<text/i);
    }
  });

  it('every file is at most 15000 bytes', () => {
    for (const svg of Object.values(rendered)) {
      expect(Buffer.byteLength(svg, 'utf8')).toBeLessThanOrEqual(15000);
    }
  });
});
