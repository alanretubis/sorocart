'use client';

import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Bars3Icon } from '@heroicons/react/24/outline';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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

export const PALETTE_ITEMS: { type: ComponentType; name: string; label: string }[] = [
  { type: 'HERO', name: 'Hero', label: 'Add Hero' },
  { type: 'PRODUCT_GRID', name: 'Product Grid', label: 'Add Product Grid' },
  { type: 'TEXT_BLOCK', name: 'Text Block', label: 'Add Text Block' },
  { type: 'CONTACT_FORM', name: 'Contact Form', label: 'Add Contact Form' },
  { type: 'IMAGE', name: 'Image', label: 'Add Image' },
];

export const isPaletteDrag = (data: unknown): data is PaletteDragData =>
  typeof data === 'object' &&
  data !== null &&
  'kind' in data &&
  data.kind === 'palette' &&
  'type' in data &&
  PALETTE_ITEMS.some((item) => item.type === data.type);

interface ItemProps {
  type: ComponentType;
  name: string;
  label: string;
  disabled: boolean;
  onAdd: (type: ComponentType) => void;
}

// The grip drags the item onto the canvas with a pointer; the Add button
// appends it and is the keyboard way in, so the grip is left out of the tab
// order and has no keyboard pickup (and no keyboard instructions) of its own.
// Drag listeners sit on the grip alone, so Space or Enter on Add still adds.
const PaletteItem = ({ type, name, label, disabled, onAdd }: ItemProps) => {
  const data: PaletteDragData = { kind: 'palette', type };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette-${type}`,
    data,
    disabled,
    attributes: { tabIndex: -1 },
  });
  return (
    <div ref={setNodeRef} className={`flex items-center gap-0.5 ${isDragging ? 'opacity-50' : ''}`.trim()}>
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
      <Button type="button" onClick={() => onAdd(type)} disabled={disabled}>
        {label}
      </Button>
    </div>
  );
};

export const ComponentPalette = ({ onAdd, atLimit = false, className = 'mb-6' }: ComponentPaletteProps) => {
  return (
    <Card className={`p-6 ${className}`.trim()}>
      <h3 className="font-bold text-slate-800 mb-1">Add Component</h3>
      <p className="text-xs text-slate-500 mb-4">Click to add at the end, or drag a grip onto the page.</p>
      <div className="flex flex-wrap gap-2">
        {PALETTE_ITEMS.map(({ type, name, label }) => (
          <PaletteItem key={type} type={type} name={name} label={label} disabled={atLimit} onAdd={onAdd} />
        ))}
      </div>
      {atLimit && (
        <p className="mt-3 text-xs text-slate-500">This page has reached the limit of {MAX_BLOCKS} blocks.</p>
      )}
    </Card>
  );
};
