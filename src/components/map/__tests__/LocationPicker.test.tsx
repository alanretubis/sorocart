import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LocationPicker } from '@/components/map/LocationPicker';
import type { GeoPoint } from '@/lib/shopper/location';
import { createFakeLeaflet } from './fakeLeaflet';

let fake: ReturnType<typeof createFakeLeaflet>;
// Each test gets a fresh fake; the mocked module forwards to whichever is current.
jest.mock('leaflet', () => new Proxy({}, {
  get: (_t, key: string) => (key === 'default' ? undefined : ((globalThis as unknown as { __fakeLeaflet: ReturnType<typeof createFakeLeaflet> }).__fakeLeaflet.L as Record<string, unknown>)[key]),
}));

let changes: (GeoPoint | null)[];
function Harness({ initial = null }: { initial?: GeoPoint | null }) {
  const [value, setValue] = useState<GeoPoint | null>(initial);
  return <LocationPicker value={value} onChange={(p) => { changes.push(p); setValue(p); }} />;
}
const ready = async () => { await waitFor(() => expect(fake.maps).toHaveLength(1)); return fake.maps[0]; };

beforeEach(() => {
  fake = createFakeLeaflet();
  (globalThis as unknown as { __fakeLeaflet: typeof fake }).__fakeLeaflet = fake;
  changes = [];
  delete process.env.NEXT_PUBLIC_MAP_TILE_URL;
});

test('the map is labelled for assistive tech and uses the configured tiles and credit', async () => {
  render(<Harness />);
  expect(screen.getByRole('application', { name: 'Map: tap to place your delivery pin' })).toBeInTheDocument();
  await ready();
  expect(fake.tiles).toEqual([{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', options: expect.objectContaining({ attribution: '© OpenStreetMap contributors' }) }]);
});

test('with no pin it starts zoomed out on the Philippines; with one, on the pin', async () => {
  render(<Harness />);
  expect((await ready())).toMatchObject({ center: { lat: 12.8797, lng: 121.774 }, zoom: 5 });
  fake = createFakeLeaflet();
  (globalThis as unknown as { __fakeLeaflet: typeof fake }).__fakeLeaflet = fake;
  render(<Harness initial={{ lat: 10.3, lng: 123.9 }} />);
  expect((await ready())).toMatchObject({ center: { lat: 10.3, lng: 123.9 }, zoom: 16 });
  await waitFor(() => expect(fake.markers[0]?.latlng).toEqual({ lat: 10.3, lng: 123.9 }));
});

test('tapping the map places the pin, rounded to 6 decimals; tapping again moves it', async () => {
  render(<Harness />);
  const map = await ready();
  map.fire('click', { latlng: { lat: 10.31234567, lng: 123.88541239 } });
  await waitFor(() => expect(changes).toEqual([{ lat: 10.312346, lng: 123.885412 }]));
  await waitFor(() => expect(fake.markers).toHaveLength(1));
  map.fire('click', { latlng: { lat: 1, lng: 2 } });
  await waitFor(() => expect(fake.markers[0].latlng).toEqual({ lat: 1, lng: 2 }));
  expect(fake.markers).toHaveLength(1);
});

test('dragging the pin moves it', async () => {
  render(<Harness initial={{ lat: 10, lng: 120 }} />);
  await ready();
  await waitFor(() => expect(fake.markers).toHaveLength(1));
  const marker = fake.markers[0];
  expect(marker.options.draggable).toBe(true);
  marker.latlng = { lat: 10.5, lng: 120.5 };
  marker.fire('dragend');
  await waitFor(() => expect(changes).toEqual([{ lat: 10.5, lng: 120.5 }]));
});

test('keyboard: Enter drops a pin at the map centre, and arrow-key panning carries the pin along', async () => {
  render(<Harness />);
  const map = await ready();
  const el = screen.getByRole('application');
  map.center = { lat: 10, lng: 120 };
  fireEvent.keyDown(el, { key: 'Enter' });
  await waitFor(() => expect(changes).toEqual([{ lat: 10, lng: 120 }]));
  fireEvent.keyDown(el, { key: 'ArrowRight' });
  map.center = { lat: 10, lng: 120.01 };
  map.fire('moveend');
  await waitFor(() => expect(changes.at(-1)).toEqual({ lat: 10, lng: 120.01 }));
});

test('panning with the mouse (no arrow key) does not move the pin', async () => {
  render(<Harness initial={{ lat: 10, lng: 120 }} />);
  const map = await ready();
  map.center = { lat: 11, lng: 121 };
  map.fire('moveend');
  await new Promise((r) => setTimeout(r, 10));
  expect(changes).toEqual([]);
});

test('Use my location drops the pin where the browser says and centres on it', async () => {
  const getCurrentPosition = jest.fn((ok: PositionCallback) => ok({ coords: { latitude: 10.31571234, longitude: 123.88544321 } } as GeolocationPosition));
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
  render(<Harness />);
  const map = await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
  await waitFor(() => expect(changes).toEqual([{ lat: 10.315712, lng: 123.885443 }]));
  expect(map).toMatchObject({ center: { lat: 10.315712, lng: 123.885443 }, zoom: 16 });
});

test('a refused or missing location says so and leaves the pin alone', async () => {
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1 } as GeolocationPositionError) }, configurable: true });
  render(<Harness initial={{ lat: 10, lng: 120 }} />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
  expect(await screen.findByRole('status')).toHaveTextContent("Couldn't get your location. Tap the map instead.");
  expect(changes).toEqual([]);
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
  fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
  expect(screen.getByRole('status')).toHaveTextContent("Couldn't get your location. Tap the map instead.");
});

test('clearing the value removes the pin; unmounting removes the map', async () => {
  const { rerender, unmount } = render(<LocationPicker value={{ lat: 1, lng: 2 }} onChange={() => undefined} />);
  const map = await ready();
  await waitFor(() => expect(fake.markers).toHaveLength(1));
  rerender(<LocationPicker value={null} onChange={() => undefined} />);
  await waitFor(() => expect(fake.markers[0].removed).toBe(true));
  unmount();
  expect(map.removed).toBe(true);
});

test('with autoFocus the map takes keyboard focus when it opens', async () => {
  render(<LocationPicker value={null} onChange={() => undefined} autoFocus />);
  expect(screen.getByRole('application')).toHaveFocus();
});
