'use client';

import React, { useState } from 'react';
import { DndContext, DragEndEvent, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bars3Icon } from '@heroicons/react/24/outline';
import { StoreComponent, ComponentType, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { blockClasses, layoutOf } from '@/lib/blockLayout';
import { createComponent, MAX_BLOCKS } from '@/lib/storeContent';
import { ComponentRenderer } from './ComponentRenderer';
import { ComponentPalette } from './ComponentPalette';
import { BlockSettings } from './BlockSettings';

const BLOCK_NAMES: Record<ComponentType, string> = {
  HERO: 'hero',
  PRODUCT_GRID: 'product grid',
  TEXT_BLOCK: 'text',
  CONTACT_FORM: 'contact form',
};

interface SortableItemProps {
  id: string;
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
  editName: string;
  isOpen: boolean;
  onToggle: (id: string) => void;
  onUpdate: (component: StoreComponent) => void;
  onRemove: (id: string) => void;
}

const SortableItem = ({ id, component, theme, publicKey, products, productsLoading, pages, basePath, editName, isOpen, onToggle, onUpdate, onRemove }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // Drag listeners/attributes live ONLY on the handle button below, not on the
  // whole item, so pointer and Space/Enter key events inside block content
  // (e.g. ContactFormBlock inputs) and the remove button never reach dnd-kit.
  return (
    <div ref={setNodeRef} style={style} className={blockClasses(layoutOf(component))}>
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-label="Drag to reorder component"
          className="mt-4 p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none rounded"
          {...attributes}
          {...listeners}
        >
          <Bars3Icon className="h-5 w-5" />
        </button>
        <div className="flex-1 min-w-0 self-stretch flex flex-col [&>*]:flex-1 [&>*]:w-full" style={{ fontFamily: theme.fontFamily }}>
          <ComponentRenderer
            component={component}
            theme={theme}
            publicKey={publicKey}
            products={products}
            productsLoading={productsLoading}
            pages={pages}
            basePath={basePath}
            interactive={false}
            wrap={false}
          />
        </div>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={editName}
          className="mt-4 px-2 py-1 text-xs font-medium text-blue-600 hover:text-blue-700 border border-blue-200 rounded"
          onClick={() => onToggle(id)}
        >
          Edit
        </button>
        <button
          type="button"
          aria-label="Remove component"
          className="text-red-400 hover:text-red-600 text-sm ml-2"
          onClick={() => onRemove(id)}
        >
          ×
        </button>
      </div>
      {isOpen && (
        <div className="ml-9">
          <BlockSettings component={component} pages={pages} onChange={onUpdate} />
        </div>
      )}
    </div>
  );
};

// Draft state (components, theme, pages) is owned by a single useStoreLayout() call
// in src/app/page.tsx and passed down, so the canvas and ThemeEditor always
// read and persist the same copy of the store. Calling useStoreLayout here as
// well would create a second, divergent copy and each side's save would
// overwrite the other's changes.
interface CanvasProps {
  publicKey: string;
  components: StoreComponent[];
  onChange: (components: StoreComponent[]) => void;
  theme: StoreTheme;
  pages: StorePage[];
  isLoading: boolean;
  products: ProductDTO[];
  productsLoading: boolean;
}

export const Canvas = ({
  publicKey,
  components,
  onChange,
  theme,
  pages,
  isLoading,
  products,
  productsLoading,
}: CanvasProps) => {
  // Only one block's settings are open at a time. The block keeps its key, so
  // editing never remounts it and typing keeps focus and cursor position.
  const [openId, setOpenId] = useState<string | null>(null);
  const basePath = `/store/${publicKey}`;

  // `distance` constraint: a drag only activates once the pointer has moved
  // more than 5px from pointerdown, so a plain click never starts a drag.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleAdd = (type: ComponentType) => {
    const newComponent = createComponent(type, crypto.randomUUID(), components.length);
    const updated = [...components, newComponent];
    setOpenId(newComponent.id);
    onChange(updated);
  };

  const handleRemove = (id: string) => {
    const updated = components.filter((c) => c.id !== id);
    if (openId === id) setOpenId(null);
    onChange(updated);
  };

  const handleUpdate = (component: StoreComponent) => {
    onChange(components.map((c) => (c.id === component.id ? component : c)));
  };

  // Edit buttons carry the block's type, plus its position among blocks of that
  // type when the page has more than one, so each name is unique.
  const editName = (comp: StoreComponent, index: number) => {
    const base = `Edit ${BLOCK_NAMES[comp.type]} block`;
    const same = components.filter((c) => c.type === comp.type);
    return same.length > 1 ? `${base} ${components.slice(0, index).filter((c) => c.type === comp.type).length + 1}` : base;
  };

  const handleToggle = (id: string) => setOpenId((current) => (current === id ? null : id));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const newComponents = [...components];
      const oldIndex = components.findIndex((i) => i.id === active.id);
      const newIndex = components.findIndex((i) => i.id === over.id);
      
      const updated = arrayMove(newComponents, oldIndex, newIndex);
      onChange(updated);
    }
  };

  if (isLoading) {
    return (
      <div className="w-full max-w-4xl mx-auto p-8 flex flex-col gap-4" role="status">
        <span className="sr-only">Loading your store layout...</span>
        <div className="h-24 bg-slate-200 rounded-lg animate-pulse" />
        <div className="h-24 bg-slate-200 rounded-lg animate-pulse" />
        <div className="h-24 bg-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div 
      className="w-full max-w-4xl mx-auto p-8 shadow-xl rounded-xl border border-slate-200 transition-colors duration-300"
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}
    >
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold" style={{ color: theme.textColor }}>Store Preview</h2>
        <span className="text-xs text-green-600 font-medium bg-green-50 px-2 py-1 rounded border border-green-100">Draft auto-saving</span>
      </div>
      <ComponentPalette onAdd={handleAdd} atLimit={components.length >= MAX_BLOCKS} />
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={components} strategy={verticalListSortingStrategy}>
          <div className="grid grid-cols-12 gap-4">
            {components.map((comp, index) => (
              <SortableItem
                key={comp.id}
                id={comp.id}
                component={comp}
                theme={theme}
                publicKey={publicKey}
                products={products}
                productsLoading={productsLoading}
                pages={pages}
                basePath={basePath}
                editName={editName(comp, index)}
                isOpen={openId === comp.id}
                onToggle={handleToggle}
                onUpdate={handleUpdate}
                onRemove={handleRemove}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};
