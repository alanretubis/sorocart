import type { GeoPoint } from '@/lib/shopper/location';

// The one place that names the map provider. Switching to another one (Google Maps, say) means changing
// these and the two components in src/components/map; saved pins are plain latitude and longitude.
const DEFAULT_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_ATTRIBUTION = '© OpenStreetMap contributors';

/** Where the map pictures come from (`NEXT_PUBLIC_MAP_TILE_URL`); the browser tests use a local stand-in. */
export function mapTileUrl(): string {
  return process.env.NEXT_PUBLIC_MAP_TILE_URL || DEFAULT_TILES;
}

/** The credit the tile provider requires on every map. */
export function mapAttribution(): string {
  return process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || DEFAULT_ATTRIBUTION;
}

/** The pin on openstreetmap.org, for directions. */
export function osmLink(p: GeoPoint): string {
  return `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`;
}

/** Where the picker starts when there is no pin yet: the whole of the Philippines. */
export const DEFAULT_CENTER: GeoPoint = { lat: 12.8797, lng: 121.774 };
export const DEFAULT_ZOOM = 5;
/** How close the map zooms to a pin. */
export const PIN_ZOOM = 16;
