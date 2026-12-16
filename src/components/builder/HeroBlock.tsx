'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { BlockLayout, HeroProps, StorePage, StoreTheme } from '@/types/store';
import { HEX_COLOR, backgroundOf, contrastRatio, cornersClass, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { resolveLink, safeImageSrc } from '@/lib/storeContent';

interface HeroBlockProps extends HeroProps {
  layout: BlockLayout;
  theme: StoreTheme;
  pages: StorePage[];
  basePath: string;
  interactive: boolean;
}

const DARK_BUTTON = '#0f172a';
const WHITE = '#ffffff';

export const HeroBlock = ({ align, layout, theme, pages, basePath, interactive, slides: additional = [], ...primary }: HeroBlockProps) => {
  const [position, setPosition] = useState(0);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const ready = additional.filter((slide) => slide.title.trim() || slide.subtitle.trim() ||
    safeImageSrc(slide.imageUrl ?? '') || (slide.buttonLabel.trim() && slide.buttonLink && resolveLink(slide.buttonLink, pages, basePath)));
  const slides = [primary, ...ready];
  const current = interactive ? Math.min(position, slides.length - 1) : 0;
  const { title, subtitle, buttonLabel, buttonLink, imageUrl } = slides[current];
  const safe = imageUrl ? safeImageSrc(imageUrl) : null;
  const showImage = safe !== null && safe !== failedImage;
  const resolved = buttonLabel.trim() && buttonLink ? resolveLink(buttonLink, pages, basePath) : null;
  const heroBackground = backgroundOf(layout) ?? theme.primaryColor;
  // The yellow button stays as it is unless it would not stand out from the hero.
  // Over an image the dark overlay always lets it stand out.
  const whiteButtonFails = !showImage && HEX_COLOR.test(heroBackground) && contrastRatio('#ffd814', heroBackground) < 3;
  const buttonClass = `relative inline-block mt-6 px-6 py-2 rounded-full font-semibold transition ${whiteButtonFails ? 'hover:opacity-90' : 'bg-[#ffd814] text-slate-900 hover:bg-[#f7ca00]'}`;
  const buttonStyle = whiteButtonFails ? { backgroundColor: DARK_BUTTON, color: readableTextOn(DARK_BUTTON) } : undefined;
  return (
    <div
      className={`relative overflow-hidden ${paddingClass(layout, 'px-6 py-12 md:px-12 md:py-16')} ${cornersClass(layout, 'rounded-md')} my-2 shadow-sm transition-colors ${align === 'left' ? 'text-left' : 'text-center'}`}
      style={{ backgroundColor: heroBackground, color: showImage ? WHITE : readableTextOn(heroBackground), backgroundImage: `linear-gradient(135deg, rgba(255,255,255,0.08), rgba(0,0,0,0.18))` }}
    >
      {/* The text sits straight in the box (each piece is `relative`, so it paints above the image). */}
      {showImage && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={safe} alt="" aria-hidden="true" onError={() => setFailedImage(safe)} className="absolute inset-0 h-full w-full object-cover" />
          {/* 60% black keeps white text at 4.5:1 or better even over a pure white image. */}
          <div className="absolute inset-0 bg-black/60" />
        </>
      )}
      {title && <h1 className="relative text-3xl font-bold break-words md:text-4xl">{title}</h1>}
      {subtitle && <p className="relative mt-2 text-lg break-words">{subtitle}</p>}
      {resolved &&
        (!interactive ? (
          <span className={buttonClass} style={buttonStyle}>{buttonLabel}</span>
        ) : resolved.external ? (
          <a href={resolved.href} target="_blank" rel="noopener noreferrer" className={buttonClass} style={buttonStyle}>
            {buttonLabel}
          </a>
        ) : (
          <Link href={resolved.href} className={buttonClass} style={buttonStyle}>
            {buttonLabel}
          </Link>
        ))}
      {interactive && slides.length > 1 && (
        <div className="relative mt-6 flex flex-wrap items-center justify-center gap-3 text-sm">
          <button type="button" aria-label="Previous slide"
            onClick={() => setPosition((current + slides.length - 1) % slides.length)}
            className="rounded-md border border-current px-3 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2">
            Previous
          </button>
          <span aria-live="polite">Slide {current + 1} of {slides.length}</span>
          <button type="button" aria-label="Next slide"
            onClick={() => setPosition((current + 1) % slides.length)}
            className="rounded-md border border-current px-3 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2">
            Next
          </button>
        </div>
      )}
    </div>
  );
};

