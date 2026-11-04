'use client';

import React from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ComponentType } from '@/types/store';
import { MAX_BLOCKS } from '@/lib/storeContent';

interface ComponentPaletteProps {
  onAdd: (type: ComponentType) => void;
  // The current page is at its block limit.
  atLimit?: boolean;
}

const PALETTE_ITEMS: { type: ComponentType; label: string }[] = [
  { type: 'HERO', label: 'Add Hero' },
  { type: 'PRODUCT_GRID', label: 'Add Product Grid' },
  { type: 'TEXT_BLOCK', label: 'Add Text Block' },
  { type: 'CONTACT_FORM', label: 'Add Contact Form' },
];

export const ComponentPalette = ({ onAdd, atLimit = false }: ComponentPaletteProps) => {
  return (
    <Card className="p-6 mb-6">
      <h3 className="font-bold text-slate-800 mb-4">Add Component</h3>
      <div className="flex flex-wrap gap-2">
        {PALETTE_ITEMS.map(({ type, label }) => (
          <Button
            key={type}
            type="button"
            onClick={() => onAdd(type)}
            disabled={atLimit}
            className="bg-blue-600 hover:bg-blue-700"
          >
            {label}
          </Button>
        ))}
      </div>
      {atLimit && (
        <p className="mt-3 text-xs text-slate-500">This page has reached the limit of {MAX_BLOCKS} blocks.</p>
      )}
    </Card>
  );
};
