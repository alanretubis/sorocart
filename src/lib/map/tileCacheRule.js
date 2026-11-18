// Which requests are map tiles, so the service worker never stores them (they show where shoppers live,
// and tile providers' terms forbid keeping them). next.config.js builds the rule at build time from the
// same NEXT_PUBLIC_MAP_TILE_URL the maps use, so switching provider keeps tiles out of the cache.
// Plain CommonJS: next.config.js requires it, and the pattern is serialized into sw.js as a literal.
const OSM_HOST = 'tile.openstreetmap.org';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function hostOf(tileUrl) {
  if (!tileUrl) return null;
  try {
    return new URL(tileUrl.replace(/\{[a-z]\}/g, '0')).host;
  } catch {
    return null;
  }
}

/** A pattern matching the configured tile host (and OpenStreetMap's), anchored at the start of the URL. */
function tileUrlPattern(tileUrl) {
  const hosts = [OSM_HOST, hostOf(tileUrl)].filter((h, i, all) => h && all.indexOf(h) === i);
  return new RegExp(`^https?://(?:${hosts.map(escape).join('|')})/`);
}

module.exports = { tileUrlPattern };
