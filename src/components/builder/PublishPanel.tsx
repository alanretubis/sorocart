'use client';

import React, { useId } from 'react';
import { toast } from 'sonner';
import { useStorePublish } from '@/hooks/useStorePublish';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { storefrontPath } from '@/lib/stores/paths';

interface Props {
  publicKey: string;
  // The store's handle, for the Preview and Open store links (null until the owner's first store exists).
  handle: string | null;
  flushDraft: () => Promise<boolean>;
  // False until the draft has loaded successfully. What's on screen before then
  // isn't known to match the saved draft, so publishing must wait.
  canPublish: boolean;
  // Slug of the page being edited; omitted for Home.
  previewSlug?: string;
  hasUnsavedChanges?: boolean;
  // The store to publish (null: the owner's first store).
  storeId?: string | null;
}

// Compact Preview and Publish buttons with the publish status beside them, for the
// builder toolbar. The status is a live region so a publish result is announced.
export const PublishPanel = ({ publicKey, handle, flushDraft, canPublish, previewSlug, hasUnsavedChanges = false, storeId = null }: Props) => {
  const { publishedAt, isLoading, statusError, isPublishing, publish, error } = useStorePublish(publicKey, flushDraft, storeId);
  const previewHint = useId();
  const publishHint = useId();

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
      <Button
        type="button"
        size="sm"
        aria-describedby={publishHint}
        onClick={async () => {
          if (await publish()) toast.success('Store published');
        }}
        disabled={isPublishing || !canPublish}
      >
        {isPublishing ? 'Publishing...' : hasUnsavedChanges ? 'Save and publish' : 'Publish'}
      </Button>
      <span id={publishHint} className="sr-only">Makes your draft visible on the live storefront.</span>
      {error && <Alert variant="destructive" className="w-full text-xs">{error}</Alert>}
    </div>
  );
};
