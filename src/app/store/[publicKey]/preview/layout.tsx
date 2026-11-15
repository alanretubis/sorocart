import { headers } from 'next/headers';
import Link from 'next/link';
import { appOrigin, getSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export default async function PreviewLayout({ children, params }: { children: React.ReactNode; params: { publicKey: string } }) {
  const request = new Request(`${appOrigin()}/`, { headers: { cookie: headers().get('cookie') ?? '' } });
  const session = await getSession(request);
  if (!session || session.publicKey !== params.publicKey) return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Verify your wallet to preview this store</h1>
      <p className="my-4">Drafts are private to the store owner.</p>
      <Link href="/" className="text-blue-700 underline focus-visible:outline focus-visible:outline-2">Return to the builder</Link>
    </main>
  );
  return children;
}
