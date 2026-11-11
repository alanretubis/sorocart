// Writes the original starter pictures to public/media from
// src/lib/starterMediaArt.ts. Run with `npm run media:generate`.
// Uses Node's built-in TypeScript type stripping (Node 22.18 or newer), so no
// extra build tool is needed.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEDIA_ICONS, promoIcon } from '../src/lib/starterMedia.ts';
import { renderStarterMedia } from '../src/lib/starterMediaArt.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mediaDir = join(root, 'public', 'media');
const files = renderStarterMedia(MEDIA_ICONS, promoIcon);

// Remove stale template folders so the folder matches the generator exactly
// (README.md is kept).
mkdirSync(mediaDir, { recursive: true });
for (const entry of readdirSync(mediaDir, { withFileTypes: true })) {
  if (entry.isDirectory()) rmSync(join(mediaDir, entry.name), { recursive: true, force: true });
}

for (const [rel, text] of Object.entries(files)) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}
console.log(`Wrote ${Object.keys(files).length} pictures to public/media`);
