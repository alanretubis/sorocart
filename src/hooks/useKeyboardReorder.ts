'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ScreenReaderInstructions } from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';

// What the grip's aria-describedby reads out, so it matches the keys below.
export const KEYBOARD_REORDER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable:
    'To move this item, press Space or Enter to pick it up, then use the arrow keys to move it earlier or later. Press Space or Enter again to drop it, or Escape to cancel.',
};

const BACK = ['ArrowUp', 'ArrowLeft'];
const FORWARD = ['ArrowDown', 'ArrowRight'];

interface Options<T extends { id: string }> {
  items: T[];
  onReorder: (items: T[]) => void;
  // The item's name as people hear it; never an id.
  label: (item: T) => string;
}

export interface HandleProps {
  ref: (node: HTMLElement | null) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  onBlur: (e: React.FocusEvent<HTMLElement>) => void;
}

// Keyboard reordering for a list of grips, used instead of dnd-kit's keyboard
// sensor, which (in the dnd-kit version used) loses a move whenever it scrolls
// the window to reach the next item. Space or Enter picks the item up, the
// arrows move it one place earlier (Up, Left) or later (Down, Right) in the
// list's own order, so a wrapped row or a grid behaves like a list, Space or
// Enter drops it and Escape puts it back. Focus leaving the grip cancels. The
// new order is reported once, on the drop, and only when it changed.
export function useKeyboardReorder<T extends { id: string }>({ items, onReorder, label }: Options<T>) {
  // The lifted item and the order on screen, kept as ids so the shown items are
  // always the current ones.
  const [lifted, setLifted] = useState<{ id: string; order: string[] } | null>(null);
  const [message, setMessage] = useState('');
  const handles = useRef(new Map<string, HTMLElement>());
  const liftedRef = useRef(lifted);
  liftedRef.current = lifted;
  const blurTimer = useRef<number | null>(null);

  const byId = new Map(items.map((i) => [i.id, i]));
  const shown: T[] = lifted
    ? [
        ...lifted.order.flatMap((id) => {
          const item = byId.get(id);
          return item ? [item] : [];
        }),
        ...items.filter((i) => !lifted.order.includes(i.id)),
      ]
    : items;

  // Moving a focused element in the DOM drops its focus, so the lifted item's
  // grip is focused again after each move, and kept in view as it moves.
  useLayoutEffect(() => {
    if (!lifted) return;
    const handle = handles.current.get(lifted.id);
    if (!handle) return;
    if (document.activeElement !== handle) handle.focus();
    handle.scrollIntoView?.({ block: 'nearest' });
  }, [lifted]);

  useEffect(
    () => () => {
      if (blurTimer.current !== null) window.clearTimeout(blurTimer.current);
    },
    []
  );

  const nameOf = (id: string) => {
    const item = byId.get(id);
    return item ? label(item) : 'the item';
  };
  const positionOf = (id: string) => items.findIndex((i) => i.id === id) + 1;

  const cancelMove = (withMessage: boolean) => {
    const current = liftedRef.current;
    if (!current) return;
    setLifted(null);
    if (withMessage) setMessage(`Moving ${nameOf(current.id)} was cancelled. It is back at position ${positionOf(current.id)}.`);
  };

  const onKeyDown = (item: T) => (e: React.KeyboardEvent<HTMLElement>) => {
    const pick = e.key === ' ' || e.key === 'Enter';
    if (!lifted) {
      if (!pick) return;
      e.preventDefault();
      setLifted({ id: item.id, order: items.map((i) => i.id) });
      setMessage(
        `Picked up ${label(item)}. It is at position ${positionOf(item.id)} of ${items.length}. Use the arrow keys to move it, Space to drop it, or Escape to cancel.`
      );
      return;
    }
    if (lifted.id !== item.id) return;
    const order = shown.map((i) => i.id);
    const from = order.indexOf(item.id);
    if (BACK.includes(e.key) || FORWARD.includes(e.key)) {
      // Never let an arrow scroll the page while an item is lifted.
      e.preventDefault();
      const to = Math.min(order.length - 1, Math.max(0, from + (BACK.includes(e.key) ? -1 : 1)));
      if (to !== from) setLifted({ id: item.id, order: arrayMove(order, from, to) });
      setMessage(`${label(item)} is at position ${to + 1} of ${order.length}.`);
    } else if (pick) {
      e.preventDefault();
      setLifted(null);
      setMessage(`${label(item)} was dropped at position ${from + 1} of ${order.length}.`);
      if (shown.some((i, index) => i.id !== items[index]?.id)) onReorder(shown);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelMove(true);
    }
  };

  // Focus moving to another control (Tab, a click on a button) cancels a move
  // at once. A blur with no new focus is either a click on empty space, or the
  // lifted grip being moved in the DOM, which the effect above refocuses in the
  // same commit; so it cancels only if, once that has settled, the grip still
  // does not have focus. (A window losing focus leaves the grip focused.)
  const onBlur = (e: React.FocusEvent<HTMLElement>) => {
    const current = liftedRef.current;
    if (!current) return;
    if (e.relatedTarget instanceof HTMLElement) {
      cancelMove(true);
      return;
    }
    if (blurTimer.current !== null) window.clearTimeout(blurTimer.current);
    blurTimer.current = window.setTimeout(() => {
      blurTimer.current = null;
      const now = liftedRef.current;
      if (!now || now.id !== current.id) return;
      if (document.activeElement === handles.current.get(now.id)) return;
      cancelMove(true);
    }, 0);
  };

  const handleProps = (item: T): HandleProps => ({
    ref: (node) => {
      if (node) handles.current.set(item.id, node);
      else handles.current.delete(item.id);
    },
    onKeyDown: onKeyDown(item),
    onBlur,
  });

  return {
    // The items in the order they are shown: the lifted order while moving.
    shown,
    liftedId: lifted?.id ?? null,
    message,
    handleProps,
    // A pointer drag starting while an item is lifted: drop the keyboard move
    // silently, so the drag works on the real order.
    cancel: () => cancelMove(false),
  };
}
