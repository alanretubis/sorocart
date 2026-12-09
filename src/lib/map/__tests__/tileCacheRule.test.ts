/** @jest-environment node */
// next.config.js is CommonJS and serializes the rule into sw.js, so the helper is plain JS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { tileUrlPattern } = require('../tileCacheRule.js') as { tileUrlPattern: (tileUrl?: string) => RegExp };

test('by default it matches OpenStreetMap tiles only', () => {
  const p = tileUrlPattern(undefined);
  expect(p.test('https://tile.openstreetmap.org/5/26/14.png')).toBe(true);
  expect(p.test('https://example.com/5/26/14.png')).toBe(false);
  expect(p.test('https://evil.example/https://tile.openstreetmap.org/1/2/3.png')).toBe(false);
});

test('a configured provider is matched by its own host (so switching never brings caching back)', () => {
  const p = tileUrlPattern('https://tiles.example.net/styles/{z}/{x}/{y}.png?key=abc');
  expect(p.test('https://tiles.example.net/styles/5/26/14.png?key=abc')).toBe(true);
  expect(p.test('https://tile.openstreetmap.org/5/26/14.png')).toBe(true);
  expect(p.test('https://tiles.example.net.attacker.io/5/26/14.png')).toBe(false);
});

test('the browser tests\' local stand-in is matched by host and port', () => {
  const p = tileUrlPattern('http://localhost:3103/{z}/{x}/{y}.png');
  expect(p.test('http://localhost:3103/5/26/14.png')).toBe(true);
  expect(p.test('http://localhost:3100/5/26/14.png')).toBe(false);
});

test('an unusable value falls back to OpenStreetMap', () => {
  expect(tileUrlPattern('not a url').test('https://tile.openstreetmap.org/1/2/3.png')).toBe(true);
});
