import { firstStoreOfWallet, storefrontPath } from '@/lib/stores/queries';

export const dynamic = 'force-dynamic';

// A wallet as typed, in any case (R3); it is looked up in upper case.
const WALLET_PATTERN = /^G[A-Z2-7]{55}$/i;

const notFound = () => new Response(
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Store not found</title></head>'
  + '<body><main><h1>Store not found</h1><p><a href="/">Go to SoroCart</a></p></main></body></html>',
  { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
);

// Storefronts moved from /store/{wallet} to /s/{handle}. An old address is a permanent redirect to the
// wallet's first store, keeping the sub-path and query; a wallet with no store, or anything else, is 404.
export async function GET(request: Request, { params }: { params: Promise<{ publicKey: string; rest?: string[] }> }) {
  const { publicKey, rest } = await params;
  const store = WALLET_PATTERN.test(publicKey) ? await firstStoreOfWallet(publicKey.toUpperCase()) : null;
  if (!store) return notFound();
  const path = storefrontPath(store.handle, (rest ?? []).map(encodeURIComponent).join('/'));
  // A relative Location: the request's Host header is not trusted to name this site.
  return new Response(null, { status: 308, headers: { Location: `${path}${new URL(request.url).search}`, 'Cache-Control': 'no-store' } });
}
