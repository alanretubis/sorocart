'use client';

import React, { useEffect, useId, useRef } from 'react';
import { SortableList } from '@/components/builder/SortableList';
import { Button } from '@/components/ui/button';

interface Props<T extends { id: string }> {
  label: string;
  items: T[];
  max: number;
  addLabel: string;
  createItem: () => T;
  // Names the item's controls ("Remove <name>", "Drag to reorder <name>"); must be unique per item.
  itemName: (item: T, index: number) => string;
  onChange: (items: T[]) => void;
  // The caller stacks the item's fields; the settings pane is narrow.
  renderItem: (item: T, update: (patch: Partial<T>) => void, index: number) => React.ReactNode;
}

export function ItemListEditor<T extends { id: string }>({ label, items, max, addLabel, createItem, itemName, onChange, renderItem }: Props<T>) {
  const uid = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // Where focus goes once a removal has re-rendered: the next item's handle, else the add button.
  const focusIndex = useRef<number | null>(null);
  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const handles = rootRef.current?.querySelectorAll<HTMLElement>('[data-sortable-item] button[aria-label^="Drag to reorder"]');
    (handles?.[index] ?? addRef.current)?.focus();
  }, [items]);
  const atLimit = items.length >= max;
  const nameFor = (item: T) => itemName(item, items.indexOf(item));
  const update = (id: string, patch: Partial<T>) => onChange(items.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      <h4 className="text-xs font-medium text-slate-500">{label}</h4>
      <SortableList
        items={items}
        onReorder={onChange}
        label={nameFor}
        className="flex flex-col gap-3"
        itemClassName="flex flex-col gap-2 p-3 border border-slate-200 rounded-lg bg-white"
        renderItem={(item, handle) => {
          const index = items.indexOf(item);
          return (
            <>
              <div className="flex items-center justify-between gap-2">
                {handle}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-red-600"
                  aria-label={`Remove ${nameFor(item)}`}
                  onClick={() => {
                    focusIndex.current = index;
                    onChange(items.filter((x) => x.id !== item.id));
                  }}
                >
                  Remove
                </Button>
              </div>
              <div className="flex flex-col gap-3 min-w-0">{renderItem(item, (patch) => update(item.id, patch), index)}</div>
            </>
          );
        }}
      />
      <Button ref={addRef} type="button" onClick={() => !atLimit && onChange([...items, createItem()])} disabled={atLimit} aria-describedby={atLimit ? `${uid}-limit` : undefined}>
        {addLabel}
      </Button>
      {atLimit && (
        <p id={`${uid}-limit`} className="text-xs text-slate-500">
          Limit of {max} reached
        </p>
      )}
    </div>
  );
}
