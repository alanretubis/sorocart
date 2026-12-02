'use client';

import React from 'react';
import { toast } from 'sonner';
import { useStorePublish } from '@/hooks/useStorePublish';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  publicKey: string;
  flushDraft: () => Promise<boolean>;
  // False until the draft has loaded successfully. What's on screen before then
  // isn't known to match the saved draft, so publishing must wait.
  canPublish: boolean;
  // Slug of the page being edited; omitted for Home.
  previewSlug?: string;
}

// Compact Preview and Publish buttons with the publish status beside them, for the
// builder toolbar. The status is a live region so a publish result is announced.
export const PublishPanel = ({ publicKey, flushDraft, canPublish, previewSlug }: Props) => {
  const { publishedAt, isLoading, statusError, isPublishing, publish, error } = useStorePublish(publicKey, flushDraft);

  return (
    <div aria-label="Publish" role="group" className="flex flex-wrap items-center gap-2">
      <div role="status" aria-live="polite" className="text-xs text-slate-600 dark:text-slate-400">
        {isLoading
          ? 'Checking publish status...'
          : publishedAt
            ? `Last published: ${new Date(publishedAt).toLocaleString()}`
            : statusError
              ? "Couldn't check publish status."
              : "Not published yet. Shoppers can't see your store until you publish."}
      </div>
      <a
        href={`/store/${publicKey}/preview${previewSlug ? `/${previewSlug}` : ''}`}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
      >
        Preview
      </a>
      {publishedAt && !isLoading && !statusError && (
        <a
          href={`/store/${publicKey}`}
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
        onClick={async () => {
          if (await publish()) toast.success('Store published');
        }}
        disabled={isPublishing || !canPublish}
      >
        {isPublishing ? 'Publishing...' : 'Publish'}
      </Button>
      {error && <Alert variant="destructive" className="w-full text-xs">{error}</Alert>}
    </div>
  );
};
