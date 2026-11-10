'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  // The row's name as read aloud (the region's label).
  label: string;
  children: React.ReactNode;
  className?: string;
}

interface Flags {
  overflowing: boolean;
  atStart: boolean;
  atEnd: boolean;
}

const FITS: Flags = { overflowing: false, atStart: true, atEnd: true };

// A row that scrolls sideways inside itself: scroll snapping, two arrow buttons
// (shown only while the content overflows) and a focusable track so the arrow
// keys scroll it natively. While it overflows the track is padded so the arrows sit
// beside the first and last card, never over their text. Below the sm width the arrows are
// hidden (and the padding with them): touch scrolls natively, and a card is never covered. The page itself never scrolls sideways.
export const ScrollRow = ({ label, children, className = '' }: Props) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const trackId = useId();
  const [flags, setFlags] = useState<Flags>(FITS);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const { scrollWidth, clientWidth, scrollLeft } = track;
    const next: Flags = {
      overflowing: scrollWidth > clientWidth + 1,
      atStart: scrollLeft <= 1,
      atEnd: scrollLeft + clientWidth >= scrollWidth - 1,
    };
    setFlags((prev) =>
      prev.overflowing === next.overflowing && prev.atStart === next.atStart && prev.atEnd === next.atEnd
        ? prev
        : next,
    );
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    track.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(track);
      Array.from(track.children).forEach((child) => observer?.observe(child));
    }
    return () => {
      track.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [measure, children]);

  const scrollByPage = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy({
      left: direction * Math.round(track.clientWidth * 0.9),
      behavior: reduced ? 'auto' : 'smooth',
    });
  };

  return (
    <div role="region" aria-label={label} className={`relative min-w-0 max-w-full ${className}`}>
      <div
        ref={trackRef}
        id={trackId}
        role="group"
        aria-label={label}
        data-scroll-track=""
        tabIndex={flags.overflowing ? 0 : undefined}
        className={`flex w-full snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2${flags.overflowing ? ' sm:px-11 sm:scroll-px-11' : ''}`}
      >
        {children}
      </div>
      {/* The arrows use aria-disabled, not disabled, at the ends so a keyboard
          user who reaches the end keeps focus on the (inert) arrow. */}
      {flags.overflowing && (
        <>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Scroll left"
            aria-controls={trackId}
            aria-disabled={flags.atStart ? true : undefined}
            onClick={() => { if (!flags.atStart) scrollByPage(-1); }}
            className="absolute left-1 top-1/2 hidden sm:inline-flex h-9 w-9 -translate-y-1/2 rounded-full bg-background shadow aria-disabled:cursor-default aria-disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Scroll right"
            aria-controls={trackId}
            aria-disabled={flags.atEnd ? true : undefined}
            onClick={() => { if (!flags.atEnd) scrollByPage(1); }}
            className="absolute right-1 top-1/2 hidden sm:inline-flex h-9 w-9 -translate-y-1/2 rounded-full bg-background shadow aria-disabled:cursor-default aria-disabled:opacity-50"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </>
      )}
    </div>
  );
};
