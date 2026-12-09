'use client';

import React, { useEffect, useState } from 'react';
import { safeImageSrc } from '@/lib/storeContent';
import { ImageAspect } from '@/types/store';

interface Props {
  src: string;
  alt: string;
  caption: string;
  aspect: ImageAspect;
  // True on the builder canvas, where an empty address shows a prompt instead of nothing.
  placeholder: boolean;
}

// Every class is a literal so the Tailwind scanner emits it.
const ASPECT_CLASS: Record<ImageAspect, string> = {
  auto: '',
  '1:1': 'aspect-square',
  '4:3': 'aspect-[4/3]',
  '16:9': 'aspect-video',
};

export const ImageBlock = ({ src, alt, caption, aspect, placeholder }: Props) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  const safe = safeImageSrc(src);
  if (!safe) {
    return placeholder ? (
      <div className="my-2 rounded-md border border-dashed p-6 text-center text-sm opacity-70">Add an image address</div>
    ) : null;
  }

  return (
    <figure className="my-2">
      {failed ? (
        <div className={`flex w-full items-center justify-center rounded-md border p-4 text-center text-sm break-words ${ASPECT_CLASS[aspect]}`}>
          {alt || 'Image unavailable'}
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={safe} alt={alt} loading="lazy" onError={() => setFailed(true)} className={`w-full rounded-md object-cover ${ASPECT_CLASS[aspect]}`} />
      )}
      {caption && <figcaption className="mt-2 text-sm break-words opacity-80">{caption}</figcaption>}
    </figure>
  );
};
