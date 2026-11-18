'use client';

import 'leaflet/dist/leaflet.css';
import React, { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { Button } from '@/components/ui/button';
import { DEFAULT_CENTER, DEFAULT_ZOOM, PIN_ZOOM } from '@/lib/map/mapConfig';
import type { GeoPoint } from '@/lib/shopper/location';
import { addTiles, type LeafletModule, loadLeaflet, pinIcon, toPoint } from './leaflet';

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

// The shopper's delivery pin: tap the map (or press Enter) to place it, drag it or tap again to move it,
// or use the browser's location. Arrow keys pan the map, and an existing pin follows the centre so it can
// be placed without a pointer.
export function LocationPicker({ value, onChange, autoFocus = false }: { value: GeoPoint | null; onChange: (p: GeoPoint | null) => void; autoFocus?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const leaflet = useRef<LeafletModule | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const marker = useRef<Leaflet.Marker | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const arrowPan = useRef(false);
  const [ready, setReady] = useState(false);
  const [geoError, setGeoError] = useState(false);

  const place = (p: GeoPoint) => { setGeoError(false); latest.current.onChange(toPoint(p)); };

  // Opened by a button that then disappears, so keyboard focus moves into the map instead of being lost.
  useEffect(() => { if (autoFocus) box.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- only when it opens

  useEffect(() => {
    let cancelled = false;
    void loadLeaflet().then((L) => {
      if (cancelled || !box.current) return;
      leaflet.current = L;
      const start = latest.current.value;
      const m = L.map(box.current, { keyboard: true, scrollWheelZoom: false });
      m.setView(start ?? DEFAULT_CENTER, start ? PIN_ZOOM : DEFAULT_ZOOM);
      addTiles(L, m);
      m.on('click', (e: Leaflet.LeafletMouseEvent) => place(e.latlng));
      m.on('moveend', () => {
        if (!arrowPan.current) return;
        arrowPan.current = false;
        if (latest.current.value) place(m.getCenter());
      });
      map.current = m;
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the map is created once; `latest` carries the current props

  // Keep the pin on the map in step with the value.
  useEffect(() => {
    const L = leaflet.current;
    const m = map.current;
    if (!ready || !L || !m) return;
    if (!value) { marker.current?.remove(); marker.current = null; return; }
    if (marker.current) { marker.current.setLatLng(value); return; }
    const mk = L.marker(value, { draggable: true, icon: pinIcon(L), keyboard: false, title: 'Delivery pin' }).addTo(m);
    mk.on('dragend', () => place(mk.getLatLng()));
    marker.current = mk;
  }, [ready, value]); // eslint-disable-line react-hooks/exhaustive-deps -- `place` reads the latest props through a ref

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (ARROWS.has(e.key)) arrowPan.current = true;
    else if (e.key === 'Enter' && map.current) { e.preventDefault(); place(map.current.getCenter()); }
  };

  const useMyLocation = () => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) { setGeoError(true); return; }
    geo.getCurrentPosition(
      (pos) => {
        const p = toPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        map.current?.setView(p, PIN_ZOOM);
        place(p);
      },
      () => setGeoError(true),
      { timeout: 10_000, maximumAge: 60_000 },
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={box}
        role="application"
        aria-label="Map: tap to place your delivery pin"
        aria-describedby="location-picker-help"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="h-[220px] w-full overflow-hidden rounded-lg border border-slate-300 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
      />
      <p id="location-picker-help" className="text-xs text-slate-600">Tap the map to move the pin. With a keyboard: arrow keys pan, Enter drops the pin.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={useMyLocation}>Use my location</Button>
        <span role="status" className="text-xs font-medium text-red-700">{geoError ? "Couldn't get your location. Tap the map instead." : ''}</span>
      </div>
    </div>
  );
}
