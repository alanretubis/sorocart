// Shortens a long key to `first…last` for display. Keys short enough that
// shortening would not save space are returned unchanged.
export function shortAddress(key: string, edge = 6): string {
  if (key.length <= 2 * edge + 3) return key;
  return `${key.slice(0, edge)}…${key.slice(-edge)}`;
}
