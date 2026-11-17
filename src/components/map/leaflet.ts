import type * as Leaflet from 'leaflet';
import { mapAttribution, mapTileUrl } from '@/lib/map/mapConfig';

export type LeafletModule = typeof Leaflet;
export type GeoLike = { lat: number; lng: number };

/** Leaflet is loaded only when a map is actually shown, never with the page. */
export async function loadLeaflet(): Promise<LeafletModule> {
  const mod = (await import('leaflet')) as LeafletModule & { default?: LeafletModule };
  return mod.default ?? mod;
}

export function addTiles(L: LeafletModule, map: Leaflet.Map): void {
  L.tileLayer(mapTileUrl(), { attribution: mapAttribution(), maxZoom: 19 }).addTo(map);
}

// Leaflet's own marker pictures are PNG files it looks for next to its script, which a bundler moves; an
// inline SVG pin needs no files.
const PIN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36" aria-hidden="true">'
  + '<path d="M14 0C6.3 0 0 6.2 0 13.9 0 24.3 14 36 14 36s14-11.7 14-22.1C28 6.2 21.7 0 14 0z" fill="#dc2626" stroke="#7f1d1d" stroke-width="1.5"/>'
  + '<circle cx="14" cy="14" r="5" fill="#fff"/></svg>';

export function pinIcon(L: LeafletModule): Leaflet.DivIcon {
  return L.divIcon({ html: PIN_SVG, className: '', iconSize: [28, 36], iconAnchor: [14, 36] });
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
export const toPoint = (p: GeoLike) => ({ lat: round6(p.lat), lng: round6(p.lng) });
