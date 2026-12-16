import { storefrontPath } from '@/lib/stores/paths';
import type { BillingStore } from '@/lib/platformAdmin/view';

// How admin billing lists name a store: its name (or handle when unnamed), its handle and its owner's wallet
// (the owner's email while the account has no wallet). One owner can have several stores, so the handle is
// what tells them apart. `link` makes the handle a link to the storefront; pass it only for a published store.
export function StoreIdentity({ store, link = false }: {
  store: Pick<BillingStore, 'name' | 'handle' | 'user'>;
  link?: boolean;
}) {
  const { name, handle } = store;
  return (
    <div className="min-w-0">
      <p className="font-medium [overflow-wrap:anywhere]">{name || handle || 'Unnamed store'}</p>
      {handle && (
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          Handle{' '}
          {link ? (
            <a href={storefrontPath(handle)} className="rounded-sm font-mono underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{handle}</a>
          ) : <span className="font-mono">{handle}</span>}
        </p>
      )}
      <p className="break-all font-mono text-xs text-muted-foreground">{store.user.publicKey ?? store.user.email ?? 'Deleted account'}</p>
    </div>
  );
}
