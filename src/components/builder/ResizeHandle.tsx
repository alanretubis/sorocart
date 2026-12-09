'use client';

import React, { useRef, useState } from 'react';
import { BlockSpan } from '@/types/store';
import { SPANS, nearestSpan } from '@/lib/blockLayout';

// The block grid marks itself with this attribute so a handle can measure it.
export const GRID_ATTR = 'data-block-grid';
// Tailwind's gap-4, used when the grid's gap cannot be read.
const FALLBACK_GAP = 16;

interface Props {
  span: BlockSpan;
  label: string;
  onResize: (span: BlockSpan) => void;
}

interface Drag {
  pointerId: number;
  startX: number;
  startSpan: BlockSpan;
  // Pixels the pointer travels per column: one column plus one gap.
  step: number;
  last: BlockSpan;
}

const MIN = SPANS[0];
const MAX = SPANS[SPANS.length - 1];

function columnStep(grid: Element): number | null {
  const { width } = grid.getBoundingClientRect();
  if (!width) return null;
  const gap = parseFloat(window.getComputedStyle(grid).columnGap);
  const g = Number.isFinite(gap) ? gap : FALLBACK_GAP;
  // 12 columns and 11 gaps fill the width, so a column plus a gap is (width + gap) / 12.
  return (width + g) / 12;
}

function keySpan(key: string, span: BlockSpan): BlockSpan | null {
  const i = SPANS.indexOf(span);
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return SPANS[Math.min(i + 1, SPANS.length - 1)];
    case 'ArrowLeft':
    case 'ArrowDown':
      return SPANS[Math.max(i - 1, 0)];
    case 'Home':
      return MIN;
    case 'End':
      return MAX;
    default:
      return null;
  }
}

// Sits in the gap on a block's right edge, clear of the block's own buttons. It handles its own pointer and key events and
// never carries the reorder listeners, so resizing can never start a reorder.
export const ResizeHandle = ({ span, label, onResize }: Props) => {
  const drag = useRef<Drag | null>(null);
  const [dragSpan, setDragSpan] = useState<BlockSpan | null>(null);

  // Ends on pointerup/cancel, and also when the browser drops the capture
  // without either (window blur, app switch), so a drag can never get stuck.
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragSpan(null);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`Resize ${label}`}
      aria-orientation="horizontal"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={span}
      aria-valuetext={`${span} of 12 columns`}
      className="group absolute inset-y-0 -right-4 z-10 hidden md:flex w-4 items-center justify-center cursor-ew-resize touch-none select-none rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      onKeyDown={(e) => {
        const next = keySpan(e.key, span);
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        if (next !== span) onResize(next);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        // One drag at a time: a second finger or a stray pointerdown never restarts it.
        if (e.button !== 0 || !e.isPrimary || drag.current) return;
        const grid = e.currentTarget.closest(`[${GRID_ATTR}]`);
        const step = grid ? columnStep(grid) : null;
        if (!step) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { pointerId: e.pointerId, startX: e.clientX, startSpan: span, step, last: span };
        setDragSpan(span);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId) return;
        // A mouse moving with no button down means the release was missed.
        if (e.pointerType === 'mouse' && e.buttons === 0) {
          end(e);
          return;
        }
        const next = nearestSpan(d.startSpan + (e.clientX - d.startX) / d.step);
        if (next === d.last) return;
        d.last = next;
        setDragSpan(next);
        onResize(next);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span
        aria-hidden="true"
        className={`h-10 w-1.5 rounded-full transition-colors ${dragSpan === null ? 'bg-slate-300 group-hover:bg-blue-400 group-focus-visible:bg-blue-500' : 'bg-blue-500'}`}
      />
      {dragSpan !== null && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 right-5 -translate-y-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 py-0.5 text-xs font-medium text-white shadow"
        >
          {`${dragSpan}/12`}
        </span>
      )}
    </div>
  );
};
