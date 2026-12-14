import { headers } from 'next/headers';
import Link from 'next/link';
import { appOrigin, getOwner } from '@/lib/auth/session';
import { currentStore } from '@/lib/stores/storefrontPage';

export const dynamic = 'force-dynamic';
// Drafts are shown only to the account that owns the store, however it signed in. An old or unknown handle passes through to the
// page, which redirects to the current handle or shows the 404 page.
export default async function PreviewLayout({ children, params }: { children: React.ReactNode; params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const store = await currentStore(handle);
  if (!store) return children;
  const request = new Request(`${appOrigin()}/`, { headers: { cookie: (await headers()).get('cookie') ?? '' } });
  const owner = await getOwner(request);
  if (!owner || owner.userId !== store.ownerId) return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Verify your wallet to preview this store</h1>
      <p className="my-4">Drafts are private to the store owner.</p>
      <Link href="/" className="text-blue-700 underline focus-visible:outline focus-visible:outline-2">Return to the builder</Link>
    </main>
  );
  return (
    <>
      <aside aria-label="Draft preview" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-800">
        <strong>Draft preview</strong>
        <span>You’re viewing the saved draft. Publish from the builder to update your live storefront.</span>
      </aside>
      {children}
    </>
  );
}
