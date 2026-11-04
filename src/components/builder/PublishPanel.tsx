'use client';

import React from 'react';
import { toast } from 'sonner';
import { useStorePublish } from '@/hooks/useStorePublish';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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

export const PublishPanel = ({ publicKey, flushDraft, canPublish, previewSlug }: Props) => {
  const { publishedAt, isLoading, statusError, isPublishing, publish, error } = useStorePublish(publicKey, flushDraft);

  return (
    <Card className="p-6 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Publish</h3>

      <div role="status" aria-live="polite">
      {isLoading ? (
        <p className="text-sm text-slate-500 mb-4">Checking publish status...</p>
      ) : publishedAt ? (
        <p className="text-sm text-slate-500 mb-4">Last published: {new Date(publishedAt).toLocaleString()}</p>
      ) : statusError ? (
        <p className="text-sm text-slate-500 mb-4">Couldn&apos;t check publish status.</p>
      ) : (
        <p className="text-sm text-slate-500 mb-4">Not published yet — shoppers can&apos;t see your store until you publish.</p>
      )}
      </div>

      {error && <Alert variant="destructive" className="mb-4 text-xs">{error}</Alert>}

      <div className="flex gap-2">
        <a
          href={`/store/${publicKey}/preview${previewSlug ? `/${previewSlug}` : ''}`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: 'outline' }), 'flex-1')}
        >
          Preview
        </a>
        <Button
          type="button"
          onClick={async () => {
            if (await publish()) toast.success('Store published');
          }}
          disabled={isPublishing || !canPublish}
          className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 disabled:opacity-100"
        >
          {isPublishing ? 'Publishing...' : 'Publish'}
        </Button>
      </div>
    </Card>
  );
};
