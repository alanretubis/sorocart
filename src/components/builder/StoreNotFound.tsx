import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';

// The URL names a store this account does not have (deleted, mistyped, or another account's). Says so and
// offers the owner's first store, rather than quietly showing another store.
export function StoreNotFound({ href }: { href: string }) {
  return (
    <Alert variant="destructive" className="mx-auto max-w-xl text-center">
      <p className="font-semibold">We couldn&apos;t find that store.</p>
      <p className="mb-4 mt-1">It may have been mistyped, or it belongs to another account.</p>
      <Link href={href} className={buttonVariants()}>Open your first store</Link>
    </Alert>
  );
}
