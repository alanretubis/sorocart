/** @jest-environment node */
import { DEFAULT_CENTER, DEFAULT_ZOOM, mapAttribution, mapTileUrl, osmLink } from '@/lib/map/mapConfig';

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });

test('OpenStreetMap is the default tile server and credit', () => {
  delete process.env.NEXT_PUBLIC_MAP_TILE_URL;
  delete process.env.NEXT_PUBLIC_MAP_ATTRIBUTION;
  expect(mapTileUrl()).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  expect(mapAttribution()).toBe('© OpenStreetMap contributors');
});

test('the environment can point the tiles elsewhere (the test server, or another provider later)', () => {
  process.env.NEXT_PUBLIC_MAP_TILE_URL = 'http://localhost:3103/{z}/{x}/{y}.png';
  process.env.NEXT_PUBLIC_MAP_ATTRIBUTION = 'Test tiles';
  expect(mapTileUrl()).toBe('http://localhost:3103/{z}/{x}/{y}.png');
  expect(mapAttribution()).toBe('Test tiles');
});

test('an empty variable falls back to the default', () => {
  process.env.NEXT_PUBLIC_MAP_TILE_URL = '';
  expect(mapTileUrl()).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
});

test('a pin opens in OpenStreetMap at street zoom', () => {
  expect(osmLink({ lat: 10.3, lng: 123.9 })).toBe('https://www.openstreetmap.org/?mlat=10.3&mlon=123.9#map=17/10.3/123.9');
});

test('with no pin the picker starts on the Philippines, zoomed out', () => {
  expect(DEFAULT_CENTER).toEqual({ lat: 12.8797, lng: 121.774 });
  expect(DEFAULT_ZOOM).toBe(5);
});
