'use client';

import React, { ReactNode } from 'react';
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
import { ReorderActions } from './ReorderActions';
import { CSS } from '@dnd-kit/utilities';
import { Bars3Icon } from '@heroicons/react/24/outline';
import { HandleProps, KEYBOARD_REORDER_INSTRUCTIONS, useKeyboardReorder } from '@/hooks/useKeyboardReorder';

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

interface RowProps {
  id: string;
  name: string;
  className?: string;
  lifted: boolean;
  handleProps: HandleProps;
  render: (handle: ReactNode) => ReactNode;
}

const SortableRow = ({ id, name, className, lifted, handleProps, render }: RowProps) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  // Translate only: items of different sizes would be stretched by a scale.
  const style = { transform: CSS.Translate.toString(transform), transition };

  // Pointer listeners live on the handle alone, so clicks, typing and
  // Space/Enter in the item's own controls never start a drag.
  const handle = (
    <button
      type="button"
      ref={handleProps.ref}
      aria-label={`Drag to reorder ${name}`}
      className={`p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none select-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
        lifted ? 'bg-blue-50 text-blue-600 ring-2 ring-blue-400' : ''
      }`.trim()}
      {...attributes}
      {...listeners}
      onKeyDown={handleProps.onKeyDown}
      onBlur={handleProps.onBlur}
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

  // Keyboard moves (Space or Enter, arrows, Space or Enter; Escape cancels)
  // come from useKeyboardReorder rather than dnd-kit's keyboard sensor; see
  // the hook for why. The list is reported once, on the drop.
  const keyboard = useKeyboardReorder({ items, onReorder, label });
  const shown = keyboard.shown;
  const [moveMessage, setMoveMessage] = React.useState('');

  const nameOf = (id: UniqueIdentifier) => {
    const item = items.find((i) => i.id === id);
    return item ? label(item) : String(id);
  };
  const positionOf = (id: UniqueIdentifier) => items.findIndex((i) => i.id === id) + 1;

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

  const move = (item: T, direction: -1 | 1) => {
    const from = items.findIndex((candidate) => candidate.id === item.id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= items.length) return;
    keyboard.cancel();
    onReorder(arrayMove(items, from, to));
    setMoveMessage(`${label(item)} moved to position ${to + 1} of ${items.length}.`);
  };

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        // A pointer drag works on the reported order, so a keyboard lift ends here.
        onDragStart={keyboard.cancel}
        onDragEnd={handleDragEnd}
        announcements={announcements}
        screenReaderInstructions={KEYBOARD_REORDER_INSTRUCTIONS}
      >
        <SortableContext items={shown} strategy={strategy === 'rect' ? rectSortingStrategy : verticalListSortingStrategy}>
          <ul className={className} data-sortable-strategy={strategy}>
            {shown.map((item, index) => (
              <SortableRow
                key={item.id}
                id={item.id}
                name={label(item)}
                className={itemClassName}
                lifted={keyboard.liftedId === item.id}
                handleProps={keyboard.handleProps(item)}
                render={(handle) => (
                  <>
                    {renderItem(item, handle)}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <ReorderActions name={label(item)} canMoveUp={index > 0} canMoveDown={index < shown.length - 1} onMove={(direction) => move(item, direction)} />
                    </div>
                  </>
                )}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {keyboard.message}
      </div>
      <div role="status" className="sr-only">{moveMessage}</div>
    </>
  );
}
