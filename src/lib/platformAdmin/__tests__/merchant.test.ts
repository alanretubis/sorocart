/** @jest-environment node */

import { nextRenewal } from '../calendar';
import type { Cadence } from '../view';

describe('merchant subscription renewal dates', () => {
  it.each<[string, Cadence, string]>([
    ['2026-01-31T23:00:00.000Z', 'MONTHLY', '2026-02-28T00:00:00.000Z'],
    ['2028-01-31T04:00:00.000Z', 'MONTHLY', '2028-02-29T00:00:00.000Z'],
    ['2028-02-29T04:00:00.000Z', 'YEARLY', '2029-02-28T00:00:00.000Z'],
    ['2026-12-15T23:00:00.000Z', 'MONTHLY', '2027-01-15T00:00:00.000Z'],
  ])('calculates a UTC renewal after %s on a %s plan', (start, cadence, expected) => {
    expect(nextRenewal(new Date(start), cadence).toISOString()).toBe(expected);
  });
});
