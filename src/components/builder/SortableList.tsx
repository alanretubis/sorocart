'use client';

import React, { ReactNode, useLayoutEffect, useRef, useState } from 'react';
import {
  Announcements,
  CollisionDetection,
  DndContext,
  DragEndEvent,
  PointerSensor,
  UniqueIdentifier,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bars3Icon } from '@heroicons/react/24/outline';

interface Props<T extends { id: string }> {
  items: T[];
  onReorder: (items: T[]) => void;
  // The item's visible name; the handle is called "Drag to reorder <label>".
  label: (item: T) => string;
  // The handle is passed in so each caller decides where it sits in the item.
  renderItem: (item: T, handle: ReactNode) => ReactNode;
  // 'rect' for items that wrap in a row (chips); 'vertical' for a stacked list.
  strategy?: 'vertical' | 'rect';
  className?: string;
  itemClassName?: string;
}

// The item under the pointer wins, so a chip dragged onto another chip in a
// wrapped row takes its place even when the two differ in size; elsewhere the
// nearest centre wins.
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCenter(args);
};

const BACK = ['ArrowUp', 'ArrowLeft'];
const FORWARD = ['ArrowDown', 'ArrowRight'];

interface RowProps {
  id: string;
  name: string;
  className?: string;
  lifted: boolean;
  handleRef: (node: HTMLButtonElement | null) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  onBlur: (e: React.FocusEvent<HTMLButtonElement>) => void;
  render: (handle: ReactNode) => ReactNode;
}

const SortableRow = ({ id, name, className, lifted, handleRef, onKeyDown, onBlur, render }: RowProps) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  // Translate only: items of different sizes would be stretched by a scale.
  const style = { transform: CSS.Translate.toString(transform), transition };

  // Pointer listeners live on the handle alone, so clicks, typing and
  // Space/Enter in the item's own controls never start a drag.
  const handle = (
    <button
      type="button"
      ref={handleRef}
      aria-label={`Drag to reorder ${name}`}
      className={`p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none select-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
        lifted ? 'bg-blue-50 text-blue-600 ring-2 ring-blue-400' : ''
      }`.trim()}
      {...attributes}
      {...listeners}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <Bars3Icon className="h-4 w-4" />
    </button>
  );

  return (
    <li
      ref={setNodeRef}
      style={style}
      data-sortable-item=""
      className={`${className ?? ''} ${isDragging || lifted ? 'relative z-10 shadow-lg' : ''} ${isDragging ? 'opacity-70' : ''}`.trim()}
    >
      {render(handle)}
    </li>
  );
};

export function SortableList<T extends { id: string }>({
  items,
  onReorder,
  label,
  renderItem,
  strategy = 'vertical',
  className,
  itemClassName,
}: Props<T>) {
  // `distance`: a drag starts only after the pointer moves 5px, so a click on
  // the handle never picks an item up.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  // Keyboard reordering is handled here rather than by dnd-kit's keyboard
  // sensor, which (in the dnd-kit version used) loses a move whenever it
  // scrolls the window to reach the next item. Space or Enter picks the item
  // up, the arrows move it through the list in order (so a wrapped row of
  // chips behaves like a list), Space or Enter drops it and Escape puts it
  // back. The list is reported once, on the drop.
  const [lifted, setLifted] = useState<{ id: string; order: T[] } | null>(null);
  const [message, setMessage] = useState('');
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const shown = lifted ? lifted.order : items;

  // Moving a focused element in the DOM drops its focus, so the lifted
  // item's handle is focused again after each move.
  useLayoutEffect(() => {
    if (!lifted) return;
    const handle = handles.current.get(lifted.id);
    if (handle && document.activeElement !== handle) {
      handle.focus();
      handle.scrollIntoView?.({ block: 'nearest' });
    }
  }, [lifted]);

  const nameOf = (id: UniqueIdentifier) => {
    const item = items.find((i) => i.id === id);
    return item ? label(item) : String(id);
  };
  const positionOf = (id: UniqueIdentifier) => items.findIndex((i) => i.id === id) + 1;

  const handleKeyDown = (item: T) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const pick = e.key === ' ' || e.key === 'Enter';
    if (!lifted) {
      if (!pick) return;
      e.preventDefault();
      setLifted({ id: item.id, order: items });
      setMessage(
        `Picked up ${label(item)}. It is at position ${positionOf(item.id)} of ${items.length}. Use the arrow keys to move it, Space to drop it, or Escape to cancel.`
      );
      return;
    }
    if (lifted.id !== item.id) return;
    const from = lifted.order.findIndex((i) => i.id === item.id);
    if (BACK.includes(e.key) || FORWARD.includes(e.key)) {
      e.preventDefault();
      const to = Math.min(lifted.order.length - 1, Math.max(0, from + (BACK.includes(e.key) ? -1 : 1)));
      if (to !== from) setLifted({ id: item.id, order: arrayMove(lifted.order, from, to) });
      setMessage(`${label(item)} is at position ${to + 1} of ${lifted.order.length}.`);
    } else if (pick) {
      e.preventDefault();
      setLifted(null);
      setMessage(`${label(item)} was dropped at position ${from + 1} of ${lifted.order.length}.`);
      if (lifted.order.some((i, index) => i.id !== items[index]?.id)) onReorder(lifted.order);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setLifted(null);
      setMessage(`Moving ${label(item)} was cancelled. It is back at position ${positionOf(item.id)}.`);
    }
  };

  // Focus moving to another control (Tab, a click) cancels a keyboard move.
  // A blur with no new focus is the lifted item being moved in the DOM.
  const handleBlur = (e: React.FocusEvent<HTMLButtonElement>) => {
    if (lifted && e.relatedTarget instanceof HTMLElement) {
      setLifted(null);
      setMessage(`Moving ${nameOf(lifted.id)} was cancelled.`);
    }
  };

  // Pointer drags: screen readers hear item names and positions, not ids.
  const announcements: Announcements = {
    onDragStart: (id) => `Picked up ${nameOf(id)}. It is at position ${positionOf(id)} of ${items.length}.`,
    onDragOver: (id, overId) =>
      overId ? `${nameOf(id)} is over position ${positionOf(overId)} of ${items.length}.` : `${nameOf(id)} is no longer over the list.`,
    // The list has already been reordered when this runs, so the dropped
    // item's own position is its new one.
    onDragEnd: (id, overId) => (overId ? `${nameOf(id)} was dropped at position ${positionOf(id)} of ${items.length}.` : `${nameOf(id)} was dropped.`),
    onDragCancel: (id) => `Moving ${nameOf(id)} was cancelled.`,
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.id === active.id);
    const to = items.findIndex((i) => i.id === over.id);
    if (from === -1 || to === -1) return;
    onReorder(arrayMove(items, from, to));
  };

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragEnd={handleDragEnd} announcements={announcements}>
        <SortableContext items={shown} strategy={strategy === 'rect' ? rectSortingStrategy : verticalListSortingStrategy}>
          <ul className={className} data-sortable-strategy={strategy}>
            {shown.map((item) => (
              <SortableRow
                key={item.id}
                id={item.id}
                name={label(item)}
                className={itemClassName}
                lifted={lifted?.id === item.id}
                handleRef={(node) => {
                  if (node) handles.current.set(item.id, node);
                  else handles.current.delete(item.id);
                }}
                onKeyDown={handleKeyDown(item)}
                onBlur={handleBlur}
                render={(handle) => renderItem(item, handle)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {message}
      </div>
    </>
  );
}
