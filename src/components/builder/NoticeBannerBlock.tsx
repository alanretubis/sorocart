'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { BlockLayout, NoticeBannerProps, StorePage } from '@/types/store';
import { paddingClass } from '@/lib/blockLayout';
import { NOTICE_TONE_COLORS, resolveLink } from '@/lib/storeContent';

interface NoticeBannerBlockProps extends NoticeBannerProps {
  storeKey: string;
  blockId: string;
  layout: BlockLayout;
  pages: StorePage[];
  basePath: string;
  interactive: boolean;
}

const dismissKey = (storeKey: string, blockId: string) => `sorocart-notice-dismissed:${storeKey}:${blockId}`;

// Storage can be blocked or full; a failure only means the notice shows again.
const wasDismissed = (key: string): boolean => {
  try {
    return window.sessionStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};
const rememberDismissed = (key: string): void => {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // dismissed for this page only
  }
};

export const NoticeBannerBlock = ({ text, link, linkLabel, tone, dismissible, storeKey, blockId, layout, pages, basePath, interactive }: NoticeBannerBlockProps) => {
  // Visible on the server and the first client render; a stored dismissal hides it after mount.
  const [hidden, setHidden] = useState(false);
  const key = dismissKey(storeKey, blockId);
  useEffect(() => {
    if (interactive && wasDismissed(key)) setHidden(true);
  }, [interactive, key]);

  const body = text.trim();
  if (!body) {
    return interactive ? null : (
      <div className={`${paddingClass(layout, 'px-4 py-3')} my-2 rounded-md border border-dashed text-center italic opacity-70`}>
        Notice banner: add the notice text in the settings
      </div>
    );
  }
  if (interactive && hidden) return null;

  const colors = NOTICE_TONE_COLORS[tone];
  const label = linkLabel.trim();
  const resolved = label && link ? resolveLink(link, pages, basePath) : null;
  const linkClass = 'font-semibold underline underline-offset-2 break-words rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

  return (
    <div
      role="region"
      aria-label="Notice"
      className={`${paddingClass(layout, 'px-4 py-3')} my-2 flex items-center gap-3 rounded-md text-left`}
      style={{ backgroundColor: colors.background, color: colors.text }}
    >
      <p className="flex-1 break-words">
        {body}
        {resolved && (
          <>
            {' '}
            {!interactive ? (
              <span className={linkClass}>{label}</span>
            ) : resolved.external ? (
              <a href={resolved.href} target="_blank" rel="noopener noreferrer" className={linkClass}>{label}</a>
            ) : (
              <Link href={resolved.href} className={linkClass}>{label}</Link>
            )}
          </>
        )}
      </p>
      {dismissible && interactive && (
        <button
          type="button"
          aria-label="Dismiss notice"
          onClick={() => {
            rememberDismissed(key);
            setHidden(true);
          }}
          className="shrink-0 rounded p-1 hover:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
