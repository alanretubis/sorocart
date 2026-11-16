'use client';

import { fontStack } from '@/lib/themePresets';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Announcements,
  ClientRect,
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  closestCenter,
  PointerSensor,
  UniqueIdentifier,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bars3Icon } from '@heroicons/react/24/outline';
import { BlockSpan, StoreComponent, ComponentType, StorePage, StoreTheme } from '@/types/store';
import { ProductDTO } from '@/types/product';
import { blockClasses, layoutOf, rowEnd, withLayout } from '@/lib/blockLayout';
import { createComponent, MAX_BLOCKS } from '@/lib/storeContent';
import { ComponentRenderer } from './ComponentRenderer';
import { ComponentPalette, isPaletteDrag, PALETTE_ITEMS } from './ComponentPalette';
import { BlockSettings } from './BlockSettings';
import { SettingsPanel } from './SettingsPanel';
import { ResizeHandle } from './ResizeHandle';
import { HandleProps, KEYBOARD_REORDER_INSTRUCTIONS, useKeyboardReorder } from '@/hooks/useKeyboardReorder';

const BLOCK_NAMES: Record<ComponentType, string> = {
  HERO: 'hero',
  PRODUCT_GRID: 'product grid',
  TEXT_BLOCK: 'text',
  CONTACT_FORM: 'contact form',
  IMAGE: 'image',
  BUTTON: 'button',
  DIVIDER: 'divider',
  NOTICE_BANNER: 'notice banner',
  FEATURE_STRIP: 'feature strip',
  FAQ: 'faq',
  TESTIMONIALS: 'testimonials',
  GALLERY: 'gallery',
  FOOTER: 'footer',
  PRODUCT_ROW: 'product row',
  PROMO_RAIL: 'promo rail',
  NEWSLETTER: 'newsletter',
};

// The droppable around the grid: a palette item dropped on it, below the
// blocks or on an empty page, is added at the end.
export const CANVAS_END_ID = 'canvas-end';

const within = (p: { x: number; y: number }, r: ClientRect) => p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;

// Blocks never collide with the canvas end, so reordering is exactly as
// before. A palette item lands on the block under the pointer (it is inserted
// before it), at the end when the pointer is below the last block, on the
// nearest block in the gaps between, and nowhere outside the canvas.
const collisionDetection: CollisionDetection = (args) => {
  const blocks = args.droppableContainers.filter((c) => c.id !== CANVAS_END_ID);
  if (!isPaletteDrag(args.active.data.current)) return closestCenter({ ...args, droppableContainers: blocks });
  const p = args.pointerCoordinates;
  if (!p) return closestCenter(args);
  const area = args.droppableContainers.find((c) => c.id === CANVAS_END_ID)?.rect.current;
  if (!area || !within(p, area)) return [];
  const hit = blocks.find((c) => c.rect.current !== null && within(p, c.rect.current));
  if (hit) return [{ id: hit.id }];
  const bottoms = blocks.flatMap((c) => (c.rect.current ? [c.rect.current.top + c.rect.current.height] : []));
  if (bottoms.length === 0 || p.y > Math.max(...bottoms)) return [{ id: CANVAS_END_ID }];
  return closestCenter({ ...args, droppableContainers: blocks });
};

// Wraps the grid and a strip below it, so an empty page (and the space after
// the last block) accepts a drop from the palette.
const CanvasDropArea = ({
  empty,
  paletteDrag,
  onEmptyClick,
  children,
}: {
  empty: boolean;
  paletteDrag: boolean;
  // Given, a click on empty canvas (not on a block, handle or button) calls it.
  onEmptyClick?: () => void;
  children: React.ReactNode;
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: CANVAS_END_ID });
  const ready = paletteDrag && isOver;
  // Empty space is the area itself, the grid's gaps and the strip below. A click
  // only counts when it also started there, so the click that ends a drag (which
  // can land on the area) never clears the selection.
  const downOnEmpty = useRef(false);
  const isEmptySpace = (target: EventTarget) =>
    target instanceof HTMLElement && (target.hasAttribute('data-canvas-drop') || target.hasAttribute('data-block-grid') || target.hasAttribute('data-canvas-strip'));
  return (
    <div
      ref={setNodeRef}
      data-canvas-drop=""
      onPointerDownCapture={onEmptyClick ? (e) => { downOnEmpty.current = isEmptySpace(e.target); } : undefined}
      onClick={onEmptyClick ? (e) => { if (downOnEmpty.current && isEmptySpace(e.target)) onEmptyClick(); downOnEmpty.current = false; } : undefined}
    >
      {children}
      {empty ? (
        <div
          data-canvas-strip=""
          className={`min-h-32 flex items-center justify-center rounded-lg border-2 border-dashed text-sm px-4 text-center ${ready ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-current opacity-60'}`}
        >
          Drag a block here, or use the buttons above.
        </div>
      ) : (
        <div
          data-canvas-strip=""
          aria-hidden="true"
          className={`mt-4 h-10 flex items-center justify-center rounded-lg border-2 border-dashed text-xs ${
            ready ? 'border-blue-500 bg-blue-50 text-blue-700' : paletteDrag ? 'border-current opacity-60' : 'border-transparent text-transparent'
          }`}
        >
          Drop here to add at the end
        </div>
      )}
    </div>
  );
};

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, details, [role="button"], [contenteditable]';

interface PreviewProps {
  component: StoreComponent;
  theme: StoreTheme;
  publicKey: string;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
  onClick?: () => void;
}

// The block as it appears on the canvas, shared by the grid cell and the drag overlay.
const BlockPreview = ({ component, theme, publicKey, products, productsLoading, pages, basePath, onClick }: PreviewProps) => (
  <div
    className="flex-1 min-w-0 self-stretch flex flex-col [&>*]:flex-1 [&>*]:w-full"
    style={{ fontFamily: fontStack(theme) }}
    onClick={onClick ? (e) => { if (!(e.target instanceof Element && e.target.closest(INTERACTIVE))) onClick(); } : undefined}
  >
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
  // The block's unique name, e.g. "hero block" or "hero block 2".
  name: string;
  lifted: boolean;
  handleProps: HandleProps;
  isOpen: boolean;
  registerEdit: (id: string, el: HTMLButtonElement | null) => void;
  onToggle: (id: string) => void;
  // Given (wide layout), a click on the block's preview selects it.
  onSelectClick?: (id: string) => void;
  onResize: (component: StoreComponent, span: BlockSpan) => void;
  onRemove: (id: string) => void;
}

const SortableItem = ({ id, name, lifted, handleProps, isOpen, registerEdit, onToggle, onSelectClick, onResize, onRemove, ...preview }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver, active } = useSortable({ id });
  // A palette item over this block will be inserted before it.
  const insertBefore = isOver && active !== null && isPaletteDrag(active.data.current);
  // Translate only: with blocks of different widths a scale would stretch them.
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  const { component } = preview;

  // Drag listeners/attributes and the keyboard reorder keys live ONLY on the
  // handle button below, not on the whole item, so pointer and Space/Enter key
  // events inside block content (e.g. ContactFormBlock inputs), the resize
  // handle and the remove button never start a move.
  return (
    <div
      ref={setNodeRef}
      style={style}
      data-block-cell=""
      data-lifted={lifted ? '' : undefined}
      data-selected={isOpen ? '' : undefined}
      className={`relative ${blockClasses(layoutOf(component))} ${isDragging ? 'opacity-50' : ''} ${
        lifted ? 'z-10 rounded-lg ring-2 ring-blue-400 shadow-lg' : isOpen ? 'rounded-lg ring-2 ring-blue-500' : ''
      }`.trim()}
    >
      {insertBefore && <div data-insert-marker="" className="absolute -left-2 top-0 bottom-0 w-1 rounded bg-blue-500" />}
      <div className="flex items-start gap-2 flex-1">
        <button
          type="button"
          ref={handleProps.ref}
          aria-label={`Drag to reorder ${name}`}
          className={`mt-4 p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none select-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
            lifted ? 'bg-blue-50 text-blue-600 ring-2 ring-blue-400' : ''
          }`.trim()}
          {...attributes}
          {...listeners}
          onKeyDown={handleProps.onKeyDown}
          onBlur={handleProps.onBlur}
        >
          <Bars3Icon className="h-5 w-5" />
        </button>
        <BlockPreview {...preview} onClick={onSelectClick ? () => onSelectClick(id) : undefined} />
        <button
          type="button"
          ref={(el) => registerEdit(id, el)}
          aria-expanded={isOpen}
          aria-label={`Edit ${name}`}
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
export type SelectReason = 'edit' | 'click' | 'add' | 'clear';

interface CanvasProps {
  publicKey: string;
  components: StoreComponent[];
  onChange: (components: StoreComponent[]) => void;
  theme: StoreTheme;
  pages: StorePage[];
  isLoading: boolean;
  products: ProductDTO[];
  productsLoading: boolean;
  // Where to render the component palette. Left out, the palette sits above the
  // blocks. Given, it is rendered inside that element (the builder sidebar) and
  // nothing renders until the element exists (null). It stays inside the canvas'
  // drag context, so its items can still be dropped among the blocks.
  paletteSlot?: HTMLElement | null;
  // Which block is selected (its settings are open). Given, the owner controls
  // it and hears changes through onSelect; left out, the canvas keeps its own.
  selectedId?: string | null;
  // Why the selection changed: Edit button, a click on a block, a block added from
  // the library, or cleared (Close, Escape, empty canvas, removal).
  onSelect?: (id: string | null, reason: SelectReason) => void;
  // Where focus should return after a settings panel closes if its canvas Edit
  // control is covered by the still-open floating settings pane.
  onSettingsClose?: () => void;
  // Where to render the selected block's settings. Left out, they open inline
  // below the block's row. Given, they render inside that element (the builder's
  // settings pane); nothing renders until the element exists (null).
  settingsSlot?: HTMLElement | null;
  // The selected settings editor is unmounted while its floating pane is hidden,
  // discarding any staged local picker state.
  settingsVisible?: boolean;
  // True while a floating pane covers the left of the canvas: inline settings then start to its right, so their controls stay reachable.
  insetPanelLeft?: boolean;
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
  paletteSlot,
  selectedId,
  onSelect,
  onSettingsClose,
  settingsSlot,
  settingsVisible = true,
  insetPanelLeft = false,
}: CanvasProps) => {
  // Only one block's settings are open at a time. The block keeps its key, so
  // editing never remounts it and typing keeps focus and cursor position.
  const [ownOpenId, setOwnOpenId] = useState<string | null>(null);
  const openId = selectedId === undefined ? ownOpenId : selectedId;
  const setOpenId = (id: string | null, reason: SelectReason) => {
    if (selectedId === undefined) setOwnOpenId(id);
    onSelect?.(id, reason);
  };
  const inSlot = settingsSlot !== undefined;
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const registerEdit = (id: string, el: HTMLButtonElement | null) => {
    if (el) editButtons.current.set(id, el);
    else editButtons.current.delete(id);
  };
  // Set when the owner picks a block with its Edit button: the panel header then
  // takes focus once it exists. A block added from the library does not.
  const focusPanelFor = useRef<string | null>(null);
  useEffect(() => {
    if (!settingsSlot || openId === null || focusPanelFor.current !== openId) return;
    focusPanelFor.current = null;
    settingsSlot.querySelector<HTMLElement>('[data-settings-header]')?.focus();
  }, [openId, settingsSlot]);
  const closeSettings = () => {
    const id = openId;
    setOpenId(null, 'clear');
    if (settingsSlot && onSettingsClose) onSettingsClose();
    else if (id !== null) editButtons.current.get(id)?.focus();
  };
  const basePath = `/store/${publicKey}`;

  // `distance` constraint: a drag only activates once the pointer has moved
  // more than 5px from pointerdown, so a plain click never starts a drag.
  // Keyboard moves are handled by useKeyboardReorder below, not by a dnd-kit
  // sensor, so the two never compete for the grip's keys.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const atLimit = components.length >= MAX_BLOCKS;

  // Add and a palette drop share this path. A new block's position is the index
  // it lands at, as Add has always done; the array order is what is saved.
  const insertAt = (type: ComponentType, index: number) => {
    if (atLimit) return;
    const newComponent = createComponent(type, crypto.randomUUID(), index);
    const updated = [...components.slice(0, index), newComponent, ...components.slice(index)];
    setOpenId(newComponent.id, 'add');
    onChange(updated);
  };

  const handleAdd = (type: ComponentType) => insertAt(type, components.length);

  const handleRemove = (id: string) => {
    const updated = components.filter((c) => c.id !== id);
    if (openId === id) setOpenId(null, 'clear');
    onChange(updated);
  };

  const handleUpdate = (component: StoreComponent) => {
    onChange(components.map((c) => (c.id === component.id ? component : c)));
  };

  // Each block's name is its type, plus its position among blocks of that type
  // when the page has more than one, so every grip, Edit button and resize
  // slider has a unique name. Names follow the saved order, so they hold still
  // while a block is being moved by keyboard.
  const names = new Map<string, string>();
  const seen = new Map<ComponentType, number>();
  for (const c of components) {
    const n = (seen.get(c.type) ?? 0) + 1;
    seen.set(c.type, n);
    const base = `${BLOCK_NAMES[c.type]} block`;
    names.set(c.id, components.filter((o) => o.type === c.type).length > 1 ? `${base} ${n}` : base);
  }
  const nameOf = (c: StoreComponent) => names.get(c.id) ?? `${BLOCK_NAMES[c.type]} block`;

  const keyboard = useKeyboardReorder({ items: components, onReorder: onChange, label: nameOf });
  // The order on screen: a block lifted by keyboard is shown where it is moving.
  const shown = keyboard.shown;

  const openIndex = shown.findIndex((c) => c.id === openId);
  const open = openIndex === -1 ? undefined : shown[openIndex];
  const panelAfter = openIndex === -1 ? -1 : rowEnd(shown.map((c) => layoutOf(c).span), openIndex);

  const handleToggle = (id: string) => {
    if (openId === id) {
      setOpenId(null, 'clear');
      return;
    }
    if (inSlot) focusPanelFor.current = id;
    setOpenId(id, 'edit');
  };

  // Wide layout only: a click on a block's preview selects it (never toggles it
  // off, never moves focus). Interactive content keeps its own clicks.
  const handleSelectClick = (id: string) => {
    if (openId !== id) setOpenId(id, 'click');
  };

  // Same path as the Layout tab: the whole component goes through handleUpdate.
  const handleResize = (component: StoreComponent, span: BlockSpan) =>
    handleUpdate(withLayout(component, { ...layoutOf(component), span }));

  const [activeId, setActiveId] = useState<string | null>(null);
  const [paletteType, setPaletteType] = useState<ComponentType | null>(null);
  const active = activeId === null ? undefined : components.find((c) => c.id === activeId);
  const paletteName = PALETTE_ITEMS.find((item) => item.type === paletteType)?.name;

  // Screen readers hear what is being moved, not internal ids.
  const dragName = (id: UniqueIdentifier) => {
    const palette = PALETTE_ITEMS.find((item) => `palette-${item.type}` === id);
    if (palette) return `new ${palette.name} block`;
    const index = components.findIndex((c) => c.id === id);
    return index === -1 ? 'Block' : `${BLOCK_NAMES[components[index].type]} block at position ${index + 1}`;
  };
  const targetName = (overId: UniqueIdentifier | undefined) => {
    if (overId === undefined) return 'nothing';
    if (overId === CANVAS_END_ID) return 'the end of the page';
    const index = components.findIndex((c) => c.id === overId);
    return index === -1 ? 'nothing' : `position ${index + 1} of ${components.length}`;
  };
  const announcements: Announcements = {
    onDragStart: (id) => `Picked up the ${dragName(id)}.`,
    onDragOver: (_id, overId) => `Over ${targetName(overId)}.`,
    onDragEnd: (_id, overId) => (overId === undefined ? 'Dropped outside the page; nothing changed.' : 'Dropped.'),
    onDragCancel: () => 'Cancelled; nothing changed.',
  };

  const clearDrag = () => {
    setActiveId(null);
    setPaletteType(null);
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    // A pointer drag works on the saved order, so a keyboard lift ends here.
    keyboard.cancel();
    const data = active.data.current;
    if (isPaletteDrag(data)) setPaletteType(data.type);
    else setActiveId(String(active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    clearDrag();
    const { active, over } = event;
    if (!over) return;
    const data = active.data.current;
    if (isPaletteDrag(data)) {
      // Insert before the block it lands on, or at the end on the canvas itself.
      const index = over.id === CANVAS_END_ID ? components.length : components.findIndex((c) => c.id === over.id);
      if (index !== -1) insertAt(data.type, index);
      return;
    }
    if (active.id === over.id) return;
    const oldIndex = components.findIndex((i) => i.id === active.id);
    const newIndex = over.id === CANVAS_END_ID ? components.length - 1 : components.findIndex((i) => i.id === over.id);
    if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
    onChange(arrayMove(components, oldIndex, newIndex));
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
      className="w-full p-8 shadow-xl rounded-xl border border-slate-200 transition-colors duration-300"
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}
    >
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold" style={{ color: theme.textColor }}>Store Preview</h2>
      </div>
      {/* The palette shares the blocks' drag context so its items can be
          dropped among them; each has its own grip, apart from the blocks'. */}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={clearDrag}
        announcements={announcements}
        screenReaderInstructions={KEYBOARD_REORDER_INSTRUCTIONS}
      >
        {paletteSlot === undefined ? (
          <ComponentPalette onAdd={handleAdd} atLimit={atLimit} />
        ) : (
          paletteSlot && createPortal(<ComponentPalette onAdd={handleAdd} atLimit={atLimit} className="" />, paletteSlot)
        )}
        <CanvasDropArea
          empty={components.length === 0}
          paletteDrag={paletteType !== null}
          onEmptyClick={inSlot && openId !== null ? () => setOpenId(null, 'clear') : undefined}
        >
          <SortableContext items={shown} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-12 gap-4" data-block-grid="">
              {/* One flat keyed list (not a list of pairs), so a block or the panel
                  moves between positions without remounting. */}
              {shown.flatMap((comp, index) => [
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
                  name={nameOf(comp)}
                  lifted={keyboard.liftedId === comp.id}
                  handleProps={keyboard.handleProps(comp)}
                  isOpen={openId === comp.id}
                  registerEdit={registerEdit}
                  onToggle={handleToggle}
                  onSelectClick={inSlot ? handleSelectClick : undefined}
                  onResize={handleResize}
                  onRemove={handleRemove}
                />,
                // The settings panel is its own full-width grid row after the last
                // block of the open block's row, so it never splits a shared row and
                // narrow blocks still get a roomy editor. It is not a sortable cell,
                // so it can never be dragged.
                !inSlot && open && index === panelAfter ? (
                  <div key={`settings-${open.id}`} data-block-panel="" className={`col-span-12 ${insetPanelLeft ? 'pl-[19rem]' : 'pl-9'}`}>
                    <BlockSettings component={open} pages={pages} products={products} onChange={handleUpdate} />
                  </div>
                ) : null,
              ])}
            </div>
          </SortableContext>
        </CanvasDropArea>
        {/* The overlay follows the pointer at the dragged block's own size while the
            block itself stays in the grid as a faded placeholder. */}
        <DragOverlay>
          {paletteName ? (
            <div data-palette-overlay="" className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground shadow-lg cursor-grabbing">
              <Bars3Icon className="h-4 w-4" />
              {paletteName}
            </div>
          ) : active ? (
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
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {keyboard.message}
      </div>
      {/* Keyed by the block, so switching blocks starts a fresh panel while typing
          (which only changes the block's props) never remounts it. */}
      {settingsSlot && settingsVisible && open && createPortal(
        <SettingsPanel key={open.id} name={nameOf(open)} onClose={closeSettings}>
          <BlockSettings component={open} pages={pages} products={products} onChange={handleUpdate} />
        </SettingsPanel>,
        settingsSlot,
      )}
    </div>
  );
};
