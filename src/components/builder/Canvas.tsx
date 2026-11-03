'use client';

import React from 'react';
import { DndContext, DragEndEvent, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bars3Icon } from '@heroicons/react/24/outline';
import { StoreComponent, ComponentType, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { ComponentRenderer } from './ComponentRenderer';
import { ComponentPalette } from './ComponentPalette';

interface SortableItemProps {
  id: string;
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
  onRemove: (id: string) => void;
}

const SortableItem = ({ id, component, theme, publicKey, products, productsLoading, onRemove }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // Drag listeners/attributes live ONLY on the handle button below, not on the
  // whole item, so pointer and Space/Enter key events inside block content
  // (e.g. ContactFormBlock inputs) and the remove button never reach dnd-kit.
  return (
    <div ref={setNodeRef} style={style}>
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
        <div className="flex-1" style={{ fontFamily: theme.fontFamily }}>
          <ComponentRenderer
            component={component}
            theme={theme}
            publicKey={publicKey}
            products={products}
            productsLoading={productsLoading}
          />
        </div>
        <button
          type="button"
          aria-label="Remove component"
          className="text-red-400 hover:text-red-600 text-sm ml-2"
          onClick={() => onRemove(id)}
        >
          ×
        </button>
      </div>
    </div>
  );
};

// Layout state (components + theme) is owned by a single useStoreLayout() call
// in src/app/page.tsx and passed down, so the canvas and ThemeEditor always
// read and persist the same copy of the store. Calling useStoreLayout here as
// well would create a second, divergent copy and each side's save would
// overwrite the other's changes.
interface CanvasProps {
  publicKey: string;
  components: StoreComponent[];
  setComponents: (components: StoreComponent[]) => void;
  theme: StoreTheme;
  saveStore: (components: StoreComponent[], theme: StoreTheme) => Promise<void>;
  isLoading: boolean;
  products: ProductDTO[];
  productsLoading: boolean;
}

export const Canvas = ({
  publicKey,
  components,
  setComponents,
  theme,
  saveStore,
  isLoading,
  products,
  productsLoading,
}: CanvasProps) => {

  // `distance` constraint: a drag only activates once the pointer has moved
  // more than 5px from pointerdown, so a plain click never starts a drag.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const defaultPropsFor = (type: ComponentType): any => {
    switch (type) {
      case 'HERO': return { title: 'New Hero Title' };
      case 'TEXT_BLOCK': return { content: 'Edit this text...' };
      default: return {};
    }
  };

  const handleAdd = (type: ComponentType) => {
    const newComponent: StoreComponent = {
      id: crypto.randomUUID(),
      type,
      props: defaultPropsFor(type),
      position: components.length,
    };
    const updated = [...components, newComponent];
    setComponents(updated);
    saveStore(updated, theme);
  };

  const handleRemove = (id: string) => {
    const updated = components.filter((c) => c.id !== id);
    setComponents(updated);
    saveStore(updated, theme);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const newComponents = [...components];
      const oldIndex = components.findIndex((i) => i.id === active.id);
      const newIndex = components.findIndex((i) => i.id === over.id);
      
      const updated = arrayMove(newComponents, oldIndex, newIndex);
      setComponents(updated);
      saveStore(updated, theme);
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
        <span className="text-xs text-green-600 font-medium bg-green-50 px-2 py-1 rounded border border-green-100">Auto-saving to Cloud</span>
      </div>
      <ComponentPalette onAdd={handleAdd} />
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={components} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-4">
            {components.map((comp) => (
              <SortableItem
                key={comp.id}
                id={comp.id}
                component={comp}
                theme={theme}
                publicKey={publicKey}
                products={products}
                productsLoading={productsLoading}
                onRemove={handleRemove}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};
