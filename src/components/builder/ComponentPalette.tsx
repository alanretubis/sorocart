'use client';

import React, { useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Bars3Icon, ChevronDownIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LIBRARY, LIBRARY_GROUPS, filterLibrary, type LibraryEntry } from '@/lib/componentLibrary';
import { ComponentType } from '@/types/store';
import { MAX_BLOCKS } from '@/lib/storeContent';

interface ComponentPaletteProps {
  onAdd: (type: ComponentType) => void;
  // The current page is at its block limit.
  atLimit?: boolean;
  // Spacing around the card; the default leaves room above the blocks.
  className?: string;
}

// What a palette item carries while it is dragged; the canvas reads it on drop.
export interface PaletteDragData {
  kind: 'palette';
  type: ComponentType;
}

export const PALETTE_ITEMS: { type: ComponentType; name: string; label: string }[] = LIBRARY.map(
  ({ type, name, label }) => ({ type, name, label })
);

export const isPaletteDrag = (data: unknown): data is PaletteDragData =>
  typeof data === 'object' &&
  data !== null &&
  'kind' in data &&
  data.kind === 'palette' &&
  'type' in data &&
  PALETTE_ITEMS.some((item) => item.type === data.type);

interface ItemProps {
  entry: LibraryEntry;
  disabled: boolean;
  onAdd: (type: ComponentType) => void;
}

// The grip drags the item onto the canvas with a pointer; the Add button
// appends it and is the keyboard way in, so the grip is left out of the tab
// order and has no keyboard pickup (and no keyboard instructions) of its own.
// Drag listeners sit on the grip alone, so Space or Enter on Add still adds.
const PaletteItem = ({ entry, disabled, onAdd }: ItemProps) => {
  const { type, name, label, description, icon: Icon } = entry;
  const data: PaletteDragData = { kind: 'palette', type };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette-${type}`,
    data,
    disabled,
    attributes: { tabIndex: -1 },
  });
  return (
    <div ref={setNodeRef} className={`${isDragging ? 'opacity-50' : ''}`.trim()}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={`Drag ${name} onto the canvas`}
          disabled={disabled}
          className="p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none rounded disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          {...attributes}
          aria-describedby={undefined}
          {...listeners}
        >
          <Bars3Icon className="h-4 w-4" />
        </button>
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
        <p className="min-w-0 flex-1 text-sm font-medium text-slate-800">{name}</p>
        <Button type="button" size="sm" className="shrink-0" onClick={() => onAdd(type)} disabled={disabled}>
          {label}
        </Button>
      </div>
      <p className="mt-1 text-xs text-slate-500 line-clamp-2">{description}</p>
    </div>
  );
};

export const ComponentPalette = ({ onAdd, atLimit = false, className = 'mb-6' }: ComponentPaletteProps) => {
  const [query, setQuery] = useState('');
  // Local and not persisted; ignored while a search is active.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const searching = query.trim() !== '';
  const toggleGroup = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const matches = filterLibrary(query);
  const count = matches.length;
  const status =
    count === 0
      ? `No components match “${query.trim()}”.`
      : `${count} component${count === 1 ? '' : 's'}`;
  return (
    <Card className={`p-6 ${className}`.trim()}>
      <h3 className="font-bold text-slate-800 mb-1">Add Component</h3>
      <p className="text-xs text-slate-500 mb-4">Click to add at the end, or drag a grip onto the page.</p>
      <div className="sticky top-0 z-10 -mx-6 mb-3 space-y-1.5 bg-card px-6 pb-2 pt-1">
        <Label htmlFor="library-search">Search components</Label>
        <Input
          id="library-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        <p role="status" className="text-xs text-slate-500">
          {status}
        </p>
      </div>
      <div className="space-y-4">
        {LIBRARY_GROUPS.map((group) => {
          const entries = matches.filter((e) => e.group === group.id);
          if (entries.length === 0) return null;
          const open = searching || !collapsed.has(group.id);
          const listId = `library-group-${group.id}`;
          return (
            <section key={group.id} className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={listId}
                  disabled={searching}
                  onClick={() => toggleGroup(group.id)}
                  className="flex w-full items-center gap-1 rounded py-1 text-left uppercase disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  {open ? <ChevronDownIcon aria-hidden="true" className="h-3 w-3 shrink-0" /> : <ChevronRightIcon aria-hidden="true" className="h-3 w-3 shrink-0" />}
                  {group.name} ({entries.length})
                </button>
              </h4>
              {open && (
                <div id={listId} className="space-y-2">
                  {entries.map((entry) => (
                    <PaletteItem key={entry.type} entry={entry} disabled={atLimit} onAdd={onAdd} />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {atLimit && (
        <p className="mt-3 text-xs text-slate-500">This page has reached the limit of {MAX_BLOCKS} blocks.</p>
      )}
    </Card>
  );
};
