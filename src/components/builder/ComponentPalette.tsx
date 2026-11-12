'use client';

import React, { useId, useRef, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Bars3Icon, ChevronDownIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Plus, Search, Shapes, X } from 'lucide-react';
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
    <div ref={setNodeRef} data-library-item className={`rounded-lg border border-slate-200 bg-white p-3 transition-colors hover:border-slate-300 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary ${isDragging ? 'opacity-50' : ''}`.trim()}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Drag ${name} onto the canvas`}
          disabled={disabled}
          className="flex h-9 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-grab active:cursor-grabbing touch-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          {...attributes}
          aria-describedby={undefined}
          {...listeners}
        >
          <Bars3Icon className="h-4 w-4" />
        </button>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700">
          <Icon aria-hidden="true" className="h-4 w-4" />
        </span>
        <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-5 text-slate-800">{name}</p>
        <Button type="button" size="sm" variant="outline" aria-label={label} className="h-9 shrink-0 gap-1 px-2" onClick={() => onAdd(type)} disabled={disabled}>
          <Plus aria-hidden="true" />
          Add
        </Button>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-600">{description}</p>
    </div>
  );
};

export const ComponentPalette = ({ onAdd, atLimit = false, className = 'mb-6' }: ComponentPaletteProps) => {
  const [query, setQuery] = useState('');
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setQuery('');
    searchRef.current?.focus();
  };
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
    <Card className={`p-4 ${className}`.trim()}>
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white"><Shapes aria-hidden="true" className="h-5 w-5" /></span>
        <div>
          <h3 className="font-semibold text-slate-900">Add Component</h3>
          <p className="mt-0.5 text-xs leading-5 text-slate-600">Build your page, one block at a time.</p>
        </div>
      </div>
      <p className="mb-4 text-xs leading-5 text-slate-600">Use Add to place a block at the end, or drag its handle onto the canvas.</p>
      {atLimit && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">This page has reached the limit of {MAX_BLOCKS} blocks.</p>
      )}
      <div className="sticky top-0 z-10 -mx-4 mb-3 space-y-2 border-b border-slate-200 bg-card px-4 pb-3 pt-2">
        <Label htmlFor={searchId} className="sr-only">Search components</Label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
          <Input
            id={searchId}
            ref={searchRef}
            type="search"
            value={query}
            placeholder="Find a component…"
            className="h-10 bg-slate-50 pl-9 pr-10 text-slate-900 placeholder:text-slate-500 [&::-webkit-search-cancel-button]:appearance-none"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query !== '') {
                event.preventDefault();
                event.stopPropagation();
                clearSearch();
              }
            }}
            autoComplete="off"
          />
          {query !== '' && (
            <Button type="button" variant="ghost" size="icon" aria-label="Clear component search" onClick={clearSearch} className="absolute right-0.5 top-0.5 h-9 w-9 text-slate-600"><X aria-hidden="true" /></Button>
          )}
        </div>
        <p role="status" className="text-xs text-slate-600">
          {status}
        </p>
      </div>
      {count === 0 && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
          <Search aria-hidden="true" className="mx-auto mb-2 h-5 w-5 text-slate-500" />
          <p className="text-sm font-medium text-slate-800">Try a different search</p>
          <p className="mt-1 text-xs leading-5 text-slate-600">Search by name or purpose, like photo, shop or email.</p>
          <Button type="button" variant="outline" size="sm" onClick={clearSearch} className="mt-3">Show all components</Button>
        </div>
      )}
      <div className="space-y-3">
        {LIBRARY_GROUPS.map((group) => {
          const entries = matches.filter((e) => e.group === group.id);
          if (entries.length === 0) return null;
          const open = searching || !collapsed.has(group.id);
          const listId = `${searchId}-group-${group.id}`;
          return (
            <section key={group.id} className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-700">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={listId}
                  disabled={searching}
                  onClick={() => toggleGroup(group.id)}
                  className="flex min-h-10 w-full items-center gap-2 rounded-md px-1 py-2 text-left hover:bg-slate-50 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {open ? <ChevronDownIcon aria-hidden="true" className="h-3 w-3 shrink-0" /> : <ChevronRightIcon aria-hidden="true" className="h-3 w-3 shrink-0" />}
                  <span className="flex-1">{group.name} <span className="ml-1 text-slate-500">({entries.length})</span></span>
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
    </Card>
  );
};
