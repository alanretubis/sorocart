// Freighter supports byte signatures (v3) and encoded strings (v4).
// Normalize at the browser boundary; the server accepts canonical base64 only.
export function walletSignature(value: string | Uint8Array): string {
  if (typeof value === 'string') {
    if (/^[A-Za-z0-9+/]{86}==$/.test(value)) return value;
    if (!/^[a-fA-F0-9]{128}$/.test(value)) throw new Error('The wallet returned an invalid signature.');
    return btoa(String.fromCharCode(...value.match(/../g)!.map((pair) => parseInt(pair, 16))));
  }
  if (value.length !== 64) throw new Error('The wallet returned an invalid signature.');
  return btoa(String.fromCharCode(...Array.from(value)));
}
