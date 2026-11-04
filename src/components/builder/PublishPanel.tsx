'use client';

import React from 'react';
import { useStorePublish } from '@/hooks/useStorePublish';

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
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Publish</h3>

      {isLoading ? (
        <p className="text-sm text-slate-500 mb-4">Checking publish status...</p>
      ) : publishedAt ? (
        <p className="text-sm text-slate-500 mb-4">Last published: {new Date(publishedAt).toLocaleString()}</p>
      ) : statusError ? (
        <p className="text-sm text-slate-500 mb-4">Couldn&apos;t check publish status.</p>
      ) : (
        <p className="text-sm text-slate-500 mb-4">Not published yet — shoppers can&apos;t see your store until you publish.</p>
      )}

      {error && <p className="text-xs text-red-500 mb-4">{error}</p>}

      <div className="flex gap-2">
        <a
          href={`/store/${publicKey}/preview${previewSlug ? `/${previewSlug}` : ''}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 py-2 text-center text-sm font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition"
        >
          Preview
        </a>
        <button
          type="button"
          onClick={() => publish()}
          disabled={isPublishing || !canPublish}
          className="flex-1 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition disabled:bg-blue-400"
        >
          {isPublishing ? 'Publishing...' : 'Publish'}
        </button>
      </div>
    </div>
  );
};
