'use client';

import React, { useState } from 'react';
import { DndContext, DragEndEvent, DragOverlay, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bars3Icon } from '@heroicons/react/24/outline';
import { BlockSpan, StoreComponent, ComponentType, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { blockClasses, layoutOf, rowEnd, withLayout } from '@/lib/blockLayout';
import { createComponent, MAX_BLOCKS } from '@/lib/storeContent';
import { ComponentRenderer } from './ComponentRenderer';
import { ComponentPalette } from './ComponentPalette';
import { BlockSettings } from './BlockSettings';
import { ResizeHandle } from './ResizeHandle';

const BLOCK_NAMES: Record<ComponentType, string> = {
  HERO: 'hero',
  PRODUCT_GRID: 'product grid',
  TEXT_BLOCK: 'text',
  CONTACT_FORM: 'contact form',
};

interface PreviewProps {
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
}

// The block as it appears on the canvas, shared by the grid cell and the drag overlay.
const BlockPreview = ({ component, theme, publicKey, products, productsLoading, pages, basePath }: PreviewProps) => (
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
);

interface SortableItemProps extends PreviewProps {
  id: string;
  name: string;
  editName: string;
  isOpen: boolean;
  onToggle: (id: string) => void;
  onResize: (component: StoreComponent, span: BlockSpan) => void;
  onRemove: (id: string) => void;
}

const SortableItem = ({ id, name, editName, isOpen, onToggle, onResize, onRemove, ...preview }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  // Translate only: with blocks of different widths a scale would stretch them.
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  const { component } = preview;

  // Drag listeners/attributes live ONLY on the handle button below, not on the
  // whole item, so pointer and Space/Enter key events inside block content
  // (e.g. ContactFormBlock inputs), the resize handle and the remove button
  // never reach dnd-kit.
  return (
    <div
      ref={setNodeRef}
      style={style}
      data-block-cell=""
      className={`relative ${blockClasses(layoutOf(component))} ${isDragging ? 'opacity-50' : ''}`.trim()}
    >
      <div className="flex items-start gap-2 flex-1">
        <button
          type="button"
          aria-label="Drag to reorder component"
          className="mt-4 p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none rounded"
          {...attributes}
          {...listeners}
        >
          <Bars3Icon className="h-5 w-5" />
        </button>
        <BlockPreview {...preview} />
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
      <ResizeHandle span={layoutOf(component).span} label={name} onResize={(span) => onResize(component, span)} />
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

  const openIndex = components.findIndex((c) => c.id === openId);
  const open = openIndex === -1 ? undefined : components[openIndex];
  const panelAfter = openIndex === -1 ? -1 : rowEnd(components.map((c) => layoutOf(c).span), openIndex);

  const handleToggle = (id: string) => setOpenId((current) => (current === id ? null : id));

  // Same path as the Layout tab: the whole component goes through handleUpdate.
  const handleResize = (component: StoreComponent, span: BlockSpan) =>
    handleUpdate(withLayout(component, { ...layoutOf(component), span }));

  const [activeId, setActiveId] = useState<string | null>(null);
  const active = activeId === null ? undefined : components.find((c) => c.id === activeId);

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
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
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <SortableContext items={components} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-12 gap-4" data-block-grid="">
            {/* One flat keyed list (not a list of pairs), so a block or the panel
                moves between positions without remounting. */}
            {components.flatMap((comp, index) => [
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
                name={`${BLOCK_NAMES[comp.type]} block`}
                editName={editName(comp, index)}
                isOpen={openId === comp.id}
                onToggle={handleToggle}
                onResize={handleResize}
                onRemove={handleRemove}
              />,
              // The settings panel is its own full-width grid row after the last
              // block of the open block's row, so it never splits a shared row and
              // narrow blocks still get a roomy editor. It is not a sortable cell,
              // so it can never be dragged.
              open && index === panelAfter ? (
                <div key={`settings-${open.id}`} data-block-panel="" className="col-span-12 pl-9">
                  <BlockSettings component={open} pages={pages} onChange={handleUpdate} />
                </div>
              ) : null,
            ])}
          </div>
        </SortableContext>
        {/* The overlay follows the pointer at the dragged block's own size while the
            block itself stays in the grid as a faded placeholder. */}
        <DragOverlay>
          {active ? (
            <div data-block-overlay="" className="flex items-start gap-2 h-full rounded-lg shadow-2xl ring-1 ring-slate-200 cursor-grabbing" style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}>
              <span className="mt-4 p-1 text-slate-400">
                <Bars3Icon className="h-5 w-5" />
              </span>
              <BlockPreview
                component={active}
                theme={theme}
                publicKey={publicKey}
                products={products}
                productsLoading={productsLoading}
                pages={pages}
                basePath={basePath}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
};
