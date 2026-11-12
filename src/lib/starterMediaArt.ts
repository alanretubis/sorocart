// Original starter artwork, drawn in code. renderStarterMedia(MEDIA_ICONS, promoIcon) returns every
// bundled picture as SVG text keyed by its file path under public/. It is pure
// and deterministic (a seeded layout, no clock or Math.random), so the drift
// test can compare it with the committed files.
//
// This module is run directly by scripts/generate-starter-media.mjs through
// Node's built-in type stripping, so it uses erasable TypeScript only (type
// annotations and `import type`; no enums, namespaces or value imports).
//
// The pictures carry no text and use only shapes, gradients and opacity.

import type { IconName, MediaTemplateId } from './starterMedia';

interface Palette {
  dark: string;
  light: string;
  accent: string;
  extra: string;
}

interface Art {
  palette: Palette;
  icons: readonly IconName[];
  // The icon on promo picture k (starterMedia's promoIcon for this template).
  promoIcon: (k: number) => IconName;
}

// starterMedia's promoIcon, passed in because this module takes no value imports.
export type PromoIconOf = (id: MediaTemplateId, k: number) => IconName;

interface Ink {
  main: string;
  shade: string;
  detail: string;
}

// Icons are not listed here: MEDIA_ICONS in src/lib/starterMedia.ts is the one
// list (the sample product names follow it), passed in to renderStarterMedia.
const PALETTES: Record<MediaTemplateId, Palette> = {
  marketplace: { dark: '#232f3e', light: '#eaeded', accent: '#f59e0b', extra: '#64748b' },
  retail: { dark: '#0f766e', light: '#f0fdfa', accent: '#f97316', extra: '#5eead4' },
  clothing: { dark: '#c2410c', light: '#fef3c7', accent: '#78350f', extra: '#d6a77a' },
  cosmetics: { dark: '#be185d', light: '#fdf2f8', accent: '#a78bfa', extra: '#f9a8d4' },
  sports: { dark: '#1d4ed8', light: '#eff6ff', accent: '#84cc16', extra: '#0ea5e9' },
};

const MEDIA_IDS: readonly MediaTemplateId[] = ['marketplace', 'retail', 'clothing', 'cosmetics', 'sports'];

// ---------- small helpers ----------

function n(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

// Mix colour a toward colour b by t (0 = a, 1 = b).
function mix(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const out = ca.map((c, i) => Math.round(c + (cb[i] - c) * t));
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const WHITE = '#ffffff';
const BLACK = '#000000';

// A small seeded generator (mulberry32) so layouts vary but never change.
function seeded(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function svg(w: number, h: number, defs: string, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    (defs ? `<defs>${defs}</defs>` : '') +
    body +
    '</svg>\n'
  );
}

function linear(id: string, from: string, to: string, x2 = 1, y2 = 1): string {
  return (
    `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`
  );
}

function radial(id: string, color: string, opacity: number): string {
  return (
    `<radialGradient id="${id}">` +
    `<stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/>` +
    `<stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`
  );
}

function circle(cx: number, cy: number, r: number, fill: string, opacity = 1): string {
  const op = opacity < 1 ? ` opacity="${n(opacity)}"` : '';
  return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"${op}/>`;
}

function rect(x: number, y: number, w: number, h: number, fill: string, rx = 0, opacity = 1): string {
  const r = rx ? ` rx="${n(rx)}"` : '';
  const op = opacity < 1 ? ` opacity="${n(opacity)}"` : '';
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${r} fill="${fill}"${op}/>`;
}

function fillPath(d: string, fill: string, opacity = 1): string {
  const op = opacity < 1 ? ` opacity="${n(opacity)}"` : '';
  return `<path d="${d}" fill="${fill}"${op}/>`;
}

function strokePath(d: string, stroke: string, width: number): string {
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// ---------- icons, drawn in a 100 x 100 box ----------

function icon(name: IconName, ink: Ink): string {
  const { main, shade, detail } = ink;
  switch (name) {
    case 'bag':
      return (
        strokePath('M37 40V30a13 13 0 0 1 26 0v10', shade, 5) +
        fillPath('M22 38h56l-4 50a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4z', main) +
        fillPath('M22 38h56l-1 10H23z', shade, 0.35) +
        circle(37, 44, 2.5, detail) +
        circle(63, 44, 2.5, detail)
      );
    case 'box':
      return (
        fillPath('M50 14L84 30L50 46L16 30z', mix(main, WHITE, 0.35)) +
        fillPath('M16 30L50 46V88L16 72z', main) +
        fillPath('M84 30L50 46V88L84 72z', shade) +
        fillPath('M30.3 23.3L35.7 20.7L69.7 36.7L64.3 39.3z', detail) +
        fillPath('M64.3 39.3L69.7 36.7V48L64.3 50.6z', detail, 0.8)
      );
    case 'tag':
      return (
        strokePath('M33 33C26 18 16 16 10 10', shade, 2.5) +
        fillPath('M20 20h34l28 28a5 5 0 0 1 0 7L55 82a5 5 0 0 1-7 0L20 54z', main) +
        strokePath('M44 52l14 14', mix(main, WHITE, 0.5), 4) +
        circle(33, 33, 5, WHITE, 0.85) +
        circle(33, 33, 2.5, detail)
      );
    case 'cart':
      return (
        rect(38, 18, 18, 18, detail, 2) +
        rect(56, 24, 14, 12, mix(detail, WHITE, 0.35), 2) +
        fillPath('M28 36h58l-9 28H36z', main, 0.3) +
        strokePath('M10 22h12l12 42h43l9-28H28', main, 6) +
        circle(42, 79, 6, shade) +
        circle(72, 79, 6, shade)
      );
    case 'gift':
      return (
        rect(18, 44, 64, 44, main, 3) +
        rect(14, 32, 72, 14, shade, 3) +
        rect(45, 32, 10, 56, detail) +
        fillPath('M50 32C40 14 24 18 30 28C33 32 42 32 50 32z', detail) +
        fillPath('M50 32C60 14 76 18 70 28C67 32 58 32 50 32z', detail) +
        rect(18, 46, 64, 4, shade, 0, 0.4)
      );
    case 'shirt':
      return (
        fillPath(
          'M36 16L22 22L8 40L22 50L28 43V88H72V43L78 50L92 40L78 22L64 16C60 25 40 25 36 16z',
          main,
        ) +
        strokePath('M36 16C40 27 60 27 64 16', shade, 3) +
        rect(56, 40, 10, 10, detail, 2, 0.8) +
        strokePath('M28 43V60M72 43V60', shade, 1.5)
      );
    case 'dress':
      return (
        strokePath('M41 10V22M59 10V22', shade, 3) +
        fillPath('M38 22h24l-2 18H40z', shade) +
        fillPath('M40 40h20l24 46q-34 8-68 0z', main) +
        rect(39, 37, 22, 5, detail, 2) +
        strokePath('M44 48L36 84M56 48L64 84', shade, 1.5)
      );
    case 'hanger':
      return (
        fillPath('M22 56h56l-5 34H27z', main) +
        fillPath('M22 56h56l-1 6H23z', shade, 0.5) +
        strokePath('M50 31V25a7 7 0 1 1 7-7', shade, 4) +
        strokePath('M50 31L14 56H86z', detail, 4)
      );
    case 'stack':
      return (
        rect(16, 66, 68, 18, main, 4) +
        rect(20, 47, 60, 19, detail, 4) +
        rect(24, 28, 52, 19, shade, 4) +
        rect(16, 72, 68, 3, WHITE, 0, 0.35) +
        rect(20, 53, 60, 3, WHITE, 0, 0.35) +
        rect(24, 34, 52, 3, WHITE, 0, 0.35)
      );
    case 'bottle':
      return (
        fillPath('M46 18h-14v5h14z', shade) +
        rect(45, 14, 10, 16, shade, 2) +
        rect(41, 28, 18, 12, shade, 2) +
        rect(28, 38, 44, 52, main, 9) +
        rect(35, 54, 30, 22, WHITE, 3, 0.55) +
        circle(50, 65, 5, detail)
      );
    case 'jar':
      return (
        rect(24, 30, 52, 15, shade, 4) +
        rect(20, 42, 60, 46, main, 12) +
        rect(20, 57, 60, 15, detail, 0, 0.7) +
        rect(28, 48, 6, 30, WHITE, 3, 0.3)
      );
    case 'lipstick':
      return (
        fillPath('M41 46V24L59 13V46z', main) +
        rect(38, 44, 24, 14, detail, 2) +
        rect(35, 56, 30, 34, shade, 3) +
        rect(40, 60, 4, 26, WHITE, 2, 0.3)
      );
    case 'droplet':
      return (
        fillPath('M50 10C50 10 22 44 22 62a28 28 0 0 0 56 0C78 44 50 10 50 10z', main) +
        fillPath('M38 58c0-8 6-17 10-22c-2 9-4 15-4 22z', WHITE, 0.45) +
        circle(76, 24, 7, detail, 0.9)
      );
    case 'leaf':
      return (
        fillPath('M18 84C18 40 46 16 86 14C86 56 62 84 18 84z', main) +
        strokePath('M22 80L72 28', mix(main, WHITE, 0.45), 3) +
        strokePath('M42 60L44 40M52 50L66 48M34 68L24 60', mix(main, WHITE, 0.45), 2) +
        circle(24, 26, 6, detail, 0.9)
      );
    case 'ball':
      return (
        circle(50, 50, 36, main) +
        strokePath('M50 14V86M14 50H86M25 24C41 40 41 60 25 76M75 24C59 40 59 60 75 76', shade, 3)
      );
    case 'shoe':
      return (
        fillPath(
          'M10 68C10 56 14 44 22 40L36 46C44 50 50 44 52 38L62 40C66 54 80 56 90 60C94 62 94 70 91 72H14C11 72 10 70 10 68z',
          main,
        ) +
        fillPath('M9 70H93V77a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z', shade) +
        fillPath('M13 58L22 41L29 44L20 62z', detail) +
        strokePath('M45 48L51 52M49 43L56 47', WHITE, 2.5)
      );
    case 'dumbbell':
      return (
        rect(18, 47, 64, 6, shade, 2) +
        rect(10, 30, 11, 40, main, 3) +
        rect(21, 35, 8, 30, main, 2) +
        rect(79, 30, 11, 40, main, 3) +
        rect(71, 35, 8, 30, main, 2) +
        rect(40, 45, 20, 10, detail, 3)
      );
    case 'racket': {
      let strings = '';
      for (let i = -2; i <= 2; i++) {
        const dx = i * 8;
        const half = 28 * Math.sqrt(1 - (dx / 24) ** 2) - 3;
        strings += `M${n(40 + dx)} ${n(38 - half)}V${n(38 + half)}`;
        const dy = i * 9;
        const halfX = 24 * Math.sqrt(1 - (dy / 28) ** 2) - 3;
        strings += `M${n(40 - halfX)} ${n(38 + dy)}H${n(40 + halfX)}`;
      }
      return (
        `<g transform="rotate(-25 50 50)">` +
        rect(37, 64, 6, 30, shade, 3) +
        `<ellipse cx="40" cy="38" rx="24" ry="28" fill="${WHITE}" fill-opacity="0.35" stroke="${main}" stroke-width="6"/>` +
        strokePath(strings, shade, 1.2) +
        '</g>' +
        circle(80, 76, 9, detail)
      );
    }
    case 'trophy':
      return (
        strokePath('M31 24H20a10 10 0 0 0 12 18M69 24H80a10 10 0 0 1-12 18', shade, 4) +
        fillPath('M30 16H70V36a20 20 0 0 1-40 0z', main) +
        rect(46, 55, 8, 15, shade) +
        rect(34, 68, 32, 8, shade, 2) +
        rect(30, 76, 40, 9, detail, 2) +
        rect(38, 22, 5, 18, WHITE, 2, 0.35)
      );
  }
}

function placeIcon(name: IconName, ink: Ink, cx: number, cy: number, size: number, opacity = 1): string {
  const s = size / 100;
  const op = opacity < 1 ? ` opacity="${n(opacity)}"` : '';
  return `<g transform="translate(${n(cx - size / 2)} ${n(cy - size / 2)}) scale(${Math.round(s * 1000) / 1000})"${op}>${icon(name, ink)}</g>`;
}

// The ink for the k-th product: rotate the main colour through the palette.
function inkFor(p: Palette, k: number): Ink {
  const mains = [p.dark, p.accent, mix(p.dark, p.extra, 0.5), mix(p.extra, p.dark, 0.25)];
  const main = mains[k % mains.length];
  const detail = main === p.accent ? p.dark : p.accent;
  return { main, shade: mix(main, BLACK, 0.28), detail };
}

function mutedInk(p: Palette, k: number, amount: number): Ink {
  const ink = inkFor(p, k);
  return {
    main: mix(ink.main, p.light, amount),
    shade: mix(ink.shade, p.light, amount),
    detail: mix(ink.detail, p.light, amount),
  };
}

// ---------- compositions ----------

function product(art: Art, id: MediaTemplateId, k: number): string {
  const p = art.palette;
  const rnd = seeded(`${id}-product-${k}`);
  const name = art.icons[k % art.icons.length];
  const ink = inkFor(p, k + Math.floor(k / art.icons.length));
  const tint = [p.extra, p.accent, p.dark][k % 3];
  const top = mix(p.light, WHITE, 0.4);
  const bottom = mix(p.light, tint, 0.16 + rnd() * 0.08);
  const defs = linear('bg', top, bottom, 0.3, 1) + radial('glow', WHITE, 0.9);
  const body =
    rect(0, 0, 600, 600, 'url(#bg)') +
    circle(120 + rnd() * 360, 90 + rnd() * 80, 110 + rnd() * 60, mix(p.light, tint, 0.22), 0.5) +
    circle(300, 280, 230, 'url(#glow)') +
    `<ellipse cx="300" cy="492" rx="185" ry="24" fill="${mix(bottom, BLACK, 0.5)}" opacity="0.12"/>` +
    placeIcon(name, ink, 300, 290, 380);
  return svg(600, 600, defs, body);
}

function promo(art: Art, id: MediaTemplateId, k: number): string {
  const p = art.palette;
  const rnd = seeded(`${id}-promo-${k}`);
  const tint = [p.extra, p.accent, p.dark, p.extra][k];
  const top = mix(p.light, tint, 0.1);
  const bottom = mix(p.light, tint, 0.24);
  const defs = linear('bg', top, bottom, 0.4, 1);
  let shapes = '';
  for (let i = 0; i < 3; i++) {
    shapes += circle(rnd() * 400, rnd() * 600, 90 + rnd() * 120, mix(p.light, tint, 0.3 + i * 0.06), 0.35);
  }
  const name = art.promoIcon(k);
  const body =
    rect(0, 0, 400, 600, 'url(#bg)') +
    shapes +
    circle(200, 430, 130, WHITE, 0.3) +
    placeIcon(name, mutedInk(p, k, 0.5), 200, 430, 200);
  return svg(400, 600, defs, body);
}

function hero(art: Art, id: MediaTemplateId): string {
  const p = art.palette;
  const rnd = seeded(`${id}-hero`);
  const defs =
    linear('bg', mix(p.light, WHITE, 0.3), mix(p.light, p.extra, 0.35), 1, 0.6) +
    radial('glow', WHITE, 0.8);
  let blobs = '';
  for (let i = 0; i < 5; i++) {
    const tint = [p.extra, p.accent, p.dark][i % 3];
    blobs += circle(rnd() * 1200, rnd() * 500, 60 + rnd() * 140, mix(p.light, tint, 0.3), 0.3);
  }
  const icons = art.icons;
  const body =
    rect(0, 0, 1200, 500, 'url(#bg)') +
    blobs +
    circle(860, 250, 230, 'url(#glow)') +
    circle(860, 260, 170, mix(p.light, p.accent, 0.22), 0.6) +
    `<ellipse cx="860" cy="430" rx="250" ry="20" fill="${p.dark}" opacity="0.1"/>` +
    placeIcon(icons[1 % icons.length], inkFor(p, 1), 680, 330, 210) +
    placeIcon(icons[2 % icons.length], inkFor(p, 2), 1050, 320, 220) +
    placeIcon(icons[0], inkFor(p, 0), 860, 250, 330);
  return svg(1200, 500, defs, body);
}

function thumb(art: Art, id: MediaTemplateId): string {
  const p = art.palette;
  const defs = linear('bg', mix(p.light, WHITE, 0.3), mix(p.light, p.extra, 0.35), 1, 0.6);
  let tiles = '';
  for (let i = 0; i < 3; i++) {
    const x = 20 + i * 124;
    tiles +=
      rect(x, 168, 112, 76, WHITE, 8) +
      placeIcon(art.icons[(i + 1) % art.icons.length], inkFor(p, i + 1), x + 56, 206, 62);
  }
  const body =
    rect(0, 0, 400, 260, mix(p.light, WHITE, 0.5)) +
    rect(0, 0, 400, 30, p.dark) +
    circle(22, 15, 6, p.accent) +
    rect(250, 12, 30, 6, mix(p.dark, WHITE, 0.5), 3) +
    rect(290, 12, 30, 6, mix(p.dark, WHITE, 0.5), 3) +
    rect(330, 12, 50, 6, p.accent, 3) +
    rect(20, 42, 360, 114, 'url(#bg)', 10) +
    rect(40, 76, 130, 14, mix(p.dark, p.light, 0.35), 4) +
    rect(40, 98, 90, 10, mix(p.dark, p.light, 0.6), 4) +
    rect(40, 120, 54, 18, p.accent, 9) +
    circle(290, 100, 50, mix(p.light, p.accent, 0.22), 0.7) +
    placeIcon(art.icons[0], inkFor(p, 0), 290, 98, 96) +
    tiles;
  return svg(400, 260, defs, body);
}

export function renderStarterMedia(icons: Record<MediaTemplateId, readonly IconName[]>, promoIcon: PromoIconOf): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of MEDIA_IDS) {
    const art: Art = { palette: PALETTES[id], icons: icons[id], promoIcon: (k) => promoIcon(id, k) };
    const dir = `public/media/${id}`;
    out[`${dir}/hero.svg`] = hero(art, id);
    for (let k = 0; k < 4; k++) out[`${dir}/promo-${k + 1}.svg`] = promo(art, id, k);
    for (let k = 0; k < 8; k++) out[`${dir}/product-${k + 1}.svg`] = product(art, id, k);
    out[`${dir}/thumb.svg`] = thumb(art, id);
  }
  return out;
}
