'use client';

import React, { useEffect, useState } from 'react';
import { BlockLayout, GalleryColumns, GalleryImage, GalleryProps, StoreTheme } from '@/types/store';
import { safeImageSrc } from '@/lib/storeContent';
import { BlockShell, EmptyHint } from './BlockShell';

interface GalleryBlockProps extends GalleryProps {
  layout: BlockLayout;
  theme: StoreTheme;
  interactive: boolean;
}

// Every class is a literal so the Tailwind scanner emits it.
const COLUMNS_CLASS: Record<GalleryColumns, string> = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-2 md:grid-cols-3',
  4: 'grid-cols-2 md:grid-cols-4',
};

// One picture; if it cannot be loaded its alt text is shown in its place, as in the Image block.
const Tile = ({ src, alt }: { src: string; alt: string }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return failed ? (
    <div className="flex aspect-square w-full items-center justify-center rounded-md border p-3 text-center text-sm break-words">{alt || 'Image unavailable'}</div>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className="aspect-square w-full rounded-md object-cover" />
  );
};

export const GalleryBlock = ({ heading, images, columns, layout, theme, interactive }: GalleryBlockProps) => {
  const usable = images.flatMap((image: GalleryImage) => {
    const src = safeImageSrc(image.imageUrl);
    return src ? [{ id: image.id, src, alt: image.alt }] : [];
  });
  if (usable.length === 0) return interactive ? null : <EmptyHint layout={layout} theme={theme}>Image gallery: add images in the settings</EmptyHint>;
  return (
    <BlockShell layout={layout} theme={theme} heading={heading.trim() || undefined}>
      <ul className={`grid ${COLUMNS_CLASS[columns]} gap-3 list-none m-0 p-0`}>
        {usable.map((image) => (
          <li key={image.id} className="min-w-0">
            <Tile src={image.src} alt={image.alt} />
          </li>
        ))}
      </ul>
    </BlockShell>
  );
};
