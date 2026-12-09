/** @jest-environment node */
import { parseLocation } from '@/lib/shopper/location';

test.each([[undefined], [null]])('no pin (%p) is null', (v) => expect(parseLocation(v)).toBeNull());

test('a pin is kept, rounded to 6 decimals', () => {
  expect(parseLocation({ lat: 10.31234567, lng: 123.8912344 })).toEqual({ lat: 10.312346, lng: 123.891234 });
});

test('the edges are valid', () => {
  expect(parseLocation({ lat: 90, lng: -180 })).toEqual({ lat: 90, lng: -180 });
  expect(parseLocation({ lat: -90, lng: 180 })).toEqual({ lat: -90, lng: 180 });
  expect(parseLocation({ lat: 0, lng: 0 })).toEqual({ lat: 0, lng: 0 });
});

test('extra keys are dropped', () => {
  expect(parseLocation({ lat: 1, lng: 2, label: 'home' })).toEqual({ lat: 1, lng: 2 });
});

test.each([
  [{ lat: 91, lng: 0 }], [{ lat: 0, lng: 180.1 }], [{ lat: NaN, lng: 0 }], [{ lat: '1', lng: 2 }], [{ lat: 1 }],
  [[1, 2]], ['1,2'], [{ lat: Infinity, lng: 0 }], [42], [true],
])('junk %p is a 400 with the spec copy', (v) => {
  expect(() => parseLocation(v)).toThrow('Choose a location on the map again.');
  try { parseLocation(v); } catch (e) { expect((e as { status?: number }).status).toBe(400); }
});
