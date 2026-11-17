import { ApiError } from '@/lib/auth/http';

/** A point on the map: the shopper's optional delivery pin. */
export interface GeoPoint { lat: number; lng: number }

const BAD = 'Choose a location on the map again.';
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const inRange = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= -max && n <= max;

// No pin (absent or null) is null. Anything else must be two finite numbers in range; it is kept to six
// decimals (about 10 cm), the precision the database stores.
export function parseLocation(input: unknown): GeoPoint | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400, BAD);
  const { lat, lng } = input as Record<string, unknown>;
  if (!inRange(lat, 90) || !inRange(lng, 180)) throw new ApiError(400, BAD);
  return { lat: round6(lat), lng: round6(lng) };
}

/** Both stored halves of a pin, or null when either is missing. */
export function storedLocation(lat: { toString(): string } | null | undefined, lng: { toString(): string } | null | undefined): GeoPoint | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  return { lat: Number(lat.toString()), lng: Number(lng.toString()) };
}
