import { act } from '@testing-library/react';

// A stand-in for the parts of Leaflet the map components use, so their behaviour can be tested in jsdom.
// Test-only: it lives in __tests__ and is never imported by app code.
type Handler = (event?: unknown) => void;
type Point = { lat: number; lng: number };

export interface FakeMap {
  options: Record<string, unknown>;
  handlers: Record<string, Handler[]>;
  center: Point;
  zoom: number;
  removed: boolean;
  fire: (name: string, event?: unknown) => void;
}
export interface FakeMarker {
  latlng: Point;
  options: Record<string, unknown>;
  handlers: Record<string, Handler[]>;
  removed: boolean;
  fire: (name: string, event?: unknown) => void;
}

export function createFakeLeaflet() {
  const maps: FakeMap[] = [];
  const markers: FakeMarker[] = [];
  const tiles: { url: string; options: Record<string, unknown> }[] = [];
  const on = (handlers: Record<string, Handler[]>) => (name: string, fn: Handler) => { (handlers[name] ??= []).push(fn); };
  // Leaflet events update React state, so they run inside act() like a user event would.
  const fire = (handlers: Record<string, Handler[]>) => (name: string, event?: unknown) => { act(() => { for (const fn of handlers[name] ?? []) fn(event); }); };

  const L = {
    map: (_el: HTMLElement, options: Record<string, unknown> = {}) => {
      const handlers: Record<string, Handler[]> = {};
      const m: FakeMap & Record<string, unknown> = {
        options, handlers, center: { lat: 0, lng: 0 }, zoom: 0, removed: false, fire: fire(handlers),
      };
      Object.assign(m, {
        on: (name: string, fn: Handler) => { on(handlers)(name, fn); return m; },
        setView: (c: [number, number] | Point, zoom: number) => { m.center = Array.isArray(c) ? { lat: c[0], lng: c[1] } : c; m.zoom = zoom; return m; },
        getCenter: () => m.center,
        getZoom: () => m.zoom,
        invalidateSize: () => m,
        remove: () => { m.removed = true; },
      });
      maps.push(m);
      return m;
    },
    tileLayer: (url: string, options: Record<string, unknown> = {}) => {
      tiles.push({ url, options });
      return { addTo: () => undefined };
    },
    marker: (latlng: [number, number] | Point, options: Record<string, unknown> = {}) => {
      const handlers: Record<string, Handler[]> = {};
      const mk: FakeMarker & Record<string, unknown> = {
        latlng: Array.isArray(latlng) ? { lat: latlng[0], lng: latlng[1] } : latlng, options, handlers, removed: false, fire: fire(handlers),
      };
      Object.assign(mk, {
        addTo: () => mk,
        on: (name: string, fn: Handler) => { on(handlers)(name, fn); return mk; },
        setLatLng: (p: [number, number] | Point) => { mk.latlng = Array.isArray(p) ? { lat: p[0], lng: p[1] } : p; return mk; },
        getLatLng: () => mk.latlng,
        remove: () => { mk.removed = true; },
      });
      markers.push(mk);
      return mk;
    },
    divIcon: (options: Record<string, unknown>) => ({ divIcon: options }),
  };
  return { L, maps, markers, tiles };
}
