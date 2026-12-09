import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { LocationMap } from '@/components/map/LocationMap';
import { createFakeLeaflet } from './fakeLeaflet';

let fake: ReturnType<typeof createFakeLeaflet>;
// Each test gets a fresh fake; the mocked module forwards to whichever is current.
jest.mock('leaflet', () => new Proxy({}, {
  get: (_t, key: string) => (key === 'default' ? undefined : ((globalThis as unknown as { __fakeLeaflet: ReturnType<typeof createFakeLeaflet> }).__fakeLeaflet.L as Record<string, unknown>)[key]),
}));

beforeEach(() => {
  fake = createFakeLeaflet();
  (globalThis as unknown as { __fakeLeaflet: typeof fake }).__fakeLeaflet = fake;
});

test('shows the pin on a still map, labelled, with a link to open it in OpenStreetMap', async () => {
  render(<LocationMap point={{ lat: 10.3, lng: 123.9 }} label="Delivery location" />);
  expect(screen.getByRole('img', { name: 'Delivery location' })).toBeInTheDocument();
  const link = screen.getByRole('link', { name: 'Open in OpenStreetMap' });
  expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=10.3&mlon=123.9#map=17/10.3/123.9');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  expect(fake.maps[0].options).toMatchObject({ dragging: false, scrollWheelZoom: false, keyboard: false, doubleClickZoom: false, touchZoom: false, boxZoom: false });
  expect(fake.maps[0]).toMatchObject({ center: { lat: 10.3, lng: 123.9 }, zoom: 16 });
  await waitFor(() => expect(fake.markers[0]?.latlng).toEqual({ lat: 10.3, lng: 123.9 }));
  expect(fake.markers[0].options).toMatchObject({ interactive: false, keyboard: false });
});

test('unmounting removes the map', async () => {
  const { unmount } = render(<LocationMap point={{ lat: 1, lng: 2 }} label="Delivery location" />);
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  unmount();
  expect(fake.maps[0].removed).toBe(true);
});

test('the still map holds no links (it is an image): the required credit is shown as text under it', async () => {
  render(<LocationMap point={{ lat: 1, lng: 2 }} label="Delivery location" />);
  await waitFor(() => expect(fake.maps).toHaveLength(1));
  expect(fake.maps[0].options).toMatchObject({ attributionControl: false });
  expect(screen.getByText('Map © OpenStreetMap contributors')).toBeInTheDocument();
});
