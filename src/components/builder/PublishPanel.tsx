'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { NOT_PUBLISHED, useStorePublish } from '@/hooks/useStorePublish';
import { useWalletLink } from '@/hooks/useStellarWallet';
import type { StellarWallet } from '@/lib/stellar/wallets';
import { ManagedWalletButton } from '@/components/site/ManagedWalletButton';
import { WalletLinkButtons } from '@/components/site/WalletLinkButtons';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { storefrontPath } from '@/lib/stores/paths';

interface Props {
  // The signed-in account (its id): publish state belongs to it, so linking a wallet keeps it.
  ownerKey: string;
  // The store's handle, for the Preview and Open store links (null until the owner's first store exists).
  handle: string | null;
  flushDraft: () => Promise<boolean>;
  // False until the draft has loaded successfully. What's on screen before then
  // isn't known to match the saved draft, so publishing must wait.
  canPublish: boolean;
  // Slug of the page being edited; omitted for Home.
  previewSlug?: string;
  hasUnsavedChanges?: boolean;
  // The last save was refused because the session is another account's now, so trying again will not help.
  accountChanged?: boolean;
  // The store to publish (null: the owner has none yet).
  storeId?: string | null;
  // The store the owner's first save created (useStoreLayout), which that same publish then carries on with.
  createdStoreId?: string | null;
}

// Compact Preview and Publish buttons with the publish status beside them, for the
// builder toolbar. The status is a live region so a publish result is announced.
export const PublishPanel = ({ ownerKey, handle, flushDraft, canPublish, previewSlug, hasUnsavedChanges = false, accountChanged = false, storeId = null, createdStoreId = null }: Props) => {
  const { publishedAt, isLoading, statusError, isPublishing, publish, error, walletRequired } = useStorePublish(ownerKey, flushDraft, storeId, createdStoreId);
  const walletLink = useWalletLink(ownerKey);
  const publishButton = useRef<HTMLButtonElement>(null);
  const previewHint = useId();
  const publishHint = useId();
  // The wallet step: an account without a wallet is refused (409 wallet_required) and connects one here.
  const [walletStep, setWalletStep] = useState(false);
  useEffect(() => { if (walletRequired) setWalletStep(true); }, [walletRequired]);

  const publishNow = async () => {
    if (await publish()) toast.success('Store published');
  };
  // Links the chosen wallet to the account, then publishes again.
  const connectAndPublish = async (wallet: StellarWallet) => {
    if (!(await walletLink.link(wallet))) return;
    setWalletStep(false);
    await publishNow();
  };

  return (
    <div aria-label="Publish" role="group" className="flex flex-wrap items-center gap-2">
      <div role="status" aria-live="polite" className="text-xs text-slate-600 dark:text-slate-400">
        {isLoading
          ? 'Checking publish status...'
          : publishedAt
            ? `Last published: ${new Date(publishedAt).toLocaleString()}`
            : statusError
              ? "Couldn't check publish status."
              : 'Not published yet'}
      </div>
      {handle && <a
        href={storefrontPath(handle, previewSlug ? `preview/${previewSlug}` : 'preview')}
        target="_blank"
        rel="noopener noreferrer"
        aria-describedby={previewHint}
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
      >
        {hasUnsavedChanges ? 'Preview saved draft' : 'Preview'}
      </a>}
      <span id={previewHint} className="sr-only">Opens the saved draft in a new tab.</span>
      {hasUnsavedChanges && <p className="text-xs text-slate-600 dark:text-slate-400">Save changes to include them in the preview.</p>}
      {handle && publishedAt && !isLoading && !statusError && (
        <a
          href={storefrontPath(handle)}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
        >
          Open store
        </a>
      )}
      {/* aria-disabled while publishing, not disabled, so the button keeps keyboard focus (and can take it back
          when the wallet step closes into a publish). */}
      <Button
        ref={publishButton}
        type="button"
        size="sm"
        aria-describedby={publishHint}
        onClick={() => { if (!isPublishing) void publishNow(); }}
        aria-disabled={isPublishing || undefined}
        disabled={!canPublish}
        className="aria-disabled:cursor-default aria-disabled:opacity-50"
      >
        {isPublishing ? 'Publishing...' : hasUnsavedChanges ? 'Save and publish' : 'Publish'}
      </Button>
      <span id={publishHint} className="sr-only">Makes your draft visible on the live storefront.</span>
      {error && <Alert variant="destructive" className="w-full text-xs">{error === NOT_PUBLISHED && !accountChanged ? `${error} Please try again.` : error}</Alert>}
      <Dialog open={walletStep} onOpenChange={(open) => { setWalletStep(open); if (!open) walletLink.clearError(); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-xl"
          onCloseAutoFocus={(event) => {
            if (!publishButton.current?.isConnected) return;
            event.preventDefault();
            publishButton.current.focus();
          }}>
          <DialogHeader>
            <DialogTitle>Connect a wallet to publish</DialogTitle>
            <DialogDescription>Payments for your stores go to this wallet. You connect it once for your account.</DialogDescription>
          </DialogHeader>
          {walletLink.error && <Alert variant="destructive">{walletLink.error}</Alert>}
          <div className="grid gap-2">
            <WalletLinkButtons wallets={walletLink.wallets} isLinking={walletLink.isLinking} onChoose={(name) => { void connectAndPublish(name); }} />
            <ManagedWalletButton accountId={ownerKey} onCreated={() => { setWalletStep(false); void publishNow(); }} />
            <DialogClose asChild>
              <Button type="button" variant="outline">Not now</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
