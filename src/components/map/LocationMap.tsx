'use client';

import 'leaflet/dist/leaflet.css';
import React, { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import { mapAttribution, osmLink, PIN_ZOOM } from '@/lib/map/mapConfig';
import type { GeoPoint } from '@/lib/shopper/location';
import { addTiles, loadLeaflet, pinIcon } from './leaflet';

// A still picture of one pin, with a link to open it in OpenStreetMap for directions.
export function LocationMap({ point, label }: { point: GeoPoint; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const { lat, lng } = point;

  useEffect(() => {
    let cancelled = false;
    void loadLeaflet().then((L) => {
      if (cancelled || !box.current) return;
      const m = L.map(box.current, {
        dragging: false, scrollWheelZoom: false, keyboard: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, zoomControl: false,
        // The map is an image, which may not hold links; the provider's credit is shown as text under it.
        attributionControl: false,
      });
      m.setView({ lat, lng }, PIN_ZOOM);
      addTiles(L, m);
      L.marker({ lat, lng }, { icon: pinIcon(L), interactive: false, keyboard: false }).addTo(m);
      map.current = m;
    });
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, [lat, lng]);

  return (
    <div className="flex flex-col gap-1">
      <div ref={box} role="img" aria-label={label} className="h-[160px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100" />
      <p className="text-xs text-slate-600">{`Map ${mapAttribution()}`}</p>
      <a href={osmLink(point)} target="_blank" rel="noopener noreferrer" className="self-start text-sm font-medium underline">Open in OpenStreetMap</a>
    </div>
  );
}
