'use client';

import React from 'react';
import { ComponentType } from '@/types/store';

interface ComponentPaletteProps {
  onAdd: (type: ComponentType) => void;
}

const PALETTE_ITEMS: { type: ComponentType; label: string }[] = [
  { type: 'HERO', label: 'Add Hero' },
  { type: 'PRODUCT_GRID', label: 'Add Product Grid' },
  { type: 'TEXT_BLOCK', label: 'Add Text Block' },
  { type: 'CONTACT_FORM', label: 'Add Contact Form' },
];

export const ComponentPalette = ({ onAdd }: ComponentPaletteProps) => {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 mb-6">
      <h3 className="font-bold text-slate-800 mb-4">Add Component</h3>
      <div className="flex flex-wrap gap-2">
        {PALETTE_ITEMS.map(({ type, label }) => (
          <button
            key={type}
            onClick={() => onAdd(type)}
            className="px-3 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-sm"
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
};
