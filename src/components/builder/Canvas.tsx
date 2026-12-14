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
import { blockClasses, blockMinHeightClass, layoutOf, rowEnd, withLayout } from '@/lib/blockLayout';
import { createComponent, MAX_BLOCKS, newDraftId } from '@/lib/storeContent';
import { ComponentRenderer } from './ComponentRenderer';
import { ComponentPalette, isPaletteDrag, PALETTE_ITEMS } from './ComponentPalette';
import { BlockSettings } from './BlockSettings';
import { ResizeHandle } from './ResizeHandle';
import { ReorderActions } from './ReorderActions';
import { Button } from '@/components/ui/button';
import { Trash2 } from 'lucide-react';
import { HandleProps, KEYBOARD_REORDER_INSTRUCTIONS, useKeyboardReorder } from '@/hooks/useKeyboardReorder';
import { storefrontPath, type StorefrontStore } from '@/lib/stores/paths';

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
  children,
}: {
  empty: boolean;
  paletteDrag: boolean;
  children: React.ReactNode;
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: CANVAS_END_ID });
  const ready = paletteDrag && isOver;
  return (
    <div ref={setNodeRef} data-canvas-drop="">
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

interface PreviewProps {
  component: StoreComponent;
  theme: StoreTheme;
  store: StorefrontStore;
  products: ProductDTO[];
  productsLoading: boolean;
  pages: StorePage[];
  basePath: string;
}

// The block as it appears on the canvas, shared by the grid cell and the drag overlay.
const BlockPreview = ({ component, theme, store, products, productsLoading, pages, basePath }: PreviewProps) => (
  <div
    className="flex-1 min-w-0 self-stretch flex flex-col [&>*]:flex-1 [&>*]:w-full"
    style={{ fontFamily: fontStack(theme) }}
  >
    <ComponentRenderer
      component={component}
      theme={theme}
      store={store}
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
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onResize: (component: StoreComponent, span: BlockSpan) => void;
  onRemove: (id: string) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: -1 | 1) => void;
}

const SortableItem = ({ id, name, lifted, handleProps, isOpen, onSelect, onToggle, onResize, onRemove, canMoveUp, canMoveDown, onMove, ...preview }: SortableItemProps) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver, active } = useSortable({ id });
  // A palette item over this block will be inserted before it.
  const insertBefore = isOver && active !== null && isPaletteDrag(active.data.current);
  // Translate only: with blocks of different widths a scale would stretch them.
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  const { component } = preview;
  const layout = layoutOf(component);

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
      className={`group relative ${blockClasses({ ...layout, minHeight: 'auto' })} ${isDragging ? 'opacity-50' : ''} ${
        lifted ? 'z-10 rounded-lg ring-2 ring-blue-400 shadow-lg' : isOpen ? 'rounded-lg ring-2 ring-blue-500' : ''
      }`.trim()}
    >
      {insertBefore && <div data-insert-marker="" className="absolute -left-2 top-0 bottom-0 w-1 rounded bg-blue-500" />}
      <div className={`flex flex-wrap items-center gap-1 rounded-t-md px-1 py-1 text-slate-900 ${isOpen ? 'bg-blue-100' : 'bg-slate-100'}`}>
        <button
          type="button"
          ref={handleProps.ref}
          aria-label={`Drag to reorder ${name}`}
          className={`grid size-8 shrink-0 place-items-center rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900 cursor-grab active:cursor-grabbing touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
            lifted ? 'bg-blue-50 text-blue-600 ring-2 ring-blue-400' : ''
          }`.trim()}
          {...attributes}
          {...listeners}
          onKeyDown={handleProps.onKeyDown}
          onBlur={handleProps.onBlur}
        >
          <Bars3Icon className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={`Edit ${name}`}
          className="min-h-8 rounded px-2 text-xs font-semibold text-slate-800 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          onClick={() => onToggle(id)}
        >
          Edit
        </button>
        {isOpen && (
          <>
            <ReorderActions name={name} canMoveUp={canMoveUp} canMoveDown={canMoveDown} onMove={onMove} />
            <Button type="button" variant="outline" size="icon" className="size-12 text-red-700 md:size-8" aria-label={`Remove ${name}`} onClick={() => onRemove(id)}>
              <Trash2 aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      <div className={`flex flex-1 flex-col ${blockMinHeightClass(layout.minHeight)}`} onClick={(event) => {
        if (event.target instanceof Element && !event.target.closest('a,button,input,textarea,select,[role="button"]')) onSelect(id);
      }}>
        <BlockPreview {...preview} />
      </div>
      <ResizeHandle span={layout.span} label={name} onResize={(span) => onResize(component, span)} />
    </div>
  );
};

// Draft state (components, theme, pages) is owned by a single useStoreLayout() call
// in src/app/page.tsx and passed down, so the canvas and ThemeEditor always
// read and persist the same copy of the store. Calling useStoreLayout here as
// well would create a second, divergent copy and each side's save would
// overwrite the other's changes.
export type SelectReason = 'edit' | 'add' | 'clear';

interface CanvasProps {
  heading?: string;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  publicKey: string;
  // The edited store's handle, for the storefront links the blocks show (null before the first save).
  handle?: string | null;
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
  outlineSlot?: HTMLElement | null;
  inspectorSlot?: HTMLElement | null;
  // Which block is selected (its settings are open). Given, the owner controls
  // it and hears changes through onSelect; left out, the canvas keeps its own.
  selectedId?: string | null;
  // Why the selection changed: Edit button, a block added from the library, or
  // cleared (Close, Escape, removal).
  onSelect?: (id: string | null, reason: SelectReason) => void;
}

export const Canvas = ({
  publicKey,
  handle = null,
  components,
  onChange,
  theme,
  pages,
  isLoading,
  products,
  productsLoading,
  heading = 'Page canvas',
  headingRef,
  paletteSlot,
  outlineSlot,
  inspectorSlot,
  selectedId,
  onSelect,
}: CanvasProps) => {
  // Only one block's settings are open at a time. The block keeps its key, so
  // editing never remounts it and typing keeps focus and cursor position.
  const [ownOpenId, setOwnOpenId] = useState<string | null>(null);
  const openId = selectedId === undefined ? ownOpenId : selectedId;
  const setOpenId = (id: string | null, reason: SelectReason) => {
    if (selectedId === undefined) setOwnOpenId(id);
    onSelect?.(id, reason);
  };
  const store: StorefrontStore = { handle: handle ?? '', ownerWallet: publicKey };
  // Before the first save there is no handle: page links stay on this page ('#/slug') rather than
  // becoming '//slug', which a browser reads as another host.
  const basePath = handle ? storefrontPath(handle) : '#';

  // `distance` constraint: a drag only activates once the pointer has moved
  // more than 5px from pointerdown, so a plain click never starts a drag.
  // Keyboard moves are handled by useKeyboardReorder below, not by a dnd-kit
  // sensor, so the two never compete for the grip's keys.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const atLimit = components.length >= MAX_BLOCKS;
  const [removed, setRemoved] = useState<{ block: StoreComponent; index: number; name: string } | null>(null);
  const [moveMessage, setMoveMessage] = useState('');
  const undoButton = useRef<HTMLButtonElement>(null);
  const internalHeading = useRef<HTMLHeadingElement>(null);
  const canvasHeading = headingRef ?? internalHeading;
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const [focusSettingsFor, setFocusSettingsFor] = useState<string | null>(null);
  useEffect(() => {
    if (removed) undoButton.current?.focus();
  }, [removed]);
  useEffect(() => {
    if (!focusSettingsFor || focusSettingsFor !== openId || !settingsHeading.current) return;
    settingsHeading.current.focus();
    setFocusSettingsFor(null);
  }, [focusSettingsFor, openId, components, inspectorSlot]);

  // Add and a palette drop share this path. A new block's position is the index
  // it lands at, as Add has always done; the array order is what is saved.
  const insertAt = (type: ComponentType, index: number) => {
    if (atLimit) return;
    const newComponent = createComponent(type, newDraftId(), index);
    const updated = [...components.slice(0, index), newComponent, ...components.slice(index)];
    setOpenId(newComponent.id, 'add');
    onChange(updated);
    return newComponent.id;
  };

  const handleAdd = (type: ComponentType) => {
    const added = insertAt(type, components.length);
    if (added) setFocusSettingsFor(added);
  };

  const handleRemove = (id: string) => {
    const index = components.findIndex((component) => component.id === id);
    if (index === -1) return;
    const block = components[index];
    setRemoved({ block, index, name: nameOf(block) });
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
  const outlineLabel = (component: StoreComponent) => {
    const { props } = component;
    const title = 'title' in props ? props.title : 'heading' in props ? props.heading : '';
    return typeof title === 'string' && title.trim() ? `${nameOf(component)} — ${title.trim().slice(0, 80)}` : nameOf(component);
  };

  const keyboard = useKeyboardReorder({ items: components, onReorder: onChange, label: nameOf });
  const move = (component: StoreComponent, direction: -1 | 1) => {
    const from = components.findIndex((item) => item.id === component.id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= components.length) return;
    keyboard.cancel();
    onChange(arrayMove(components, from, to));
    setMoveMessage(`${nameOf(component)} moved to position ${to + 1} of ${components.length}.`);
  };
  // The order on screen: a block lifted by keyboard is shown where it is moving.
  const shown = keyboard.shown;

  const openIndex = shown.findIndex((c) => c.id === openId);
  const open = openIndex === -1 ? undefined : shown[openIndex];
  const panelAfter = openIndex === -1 ? -1 : rowEnd(shown.map((c) => layoutOf(c).span), openIndex);
  const selectFromOutline = (id: string) => {
    setOpenId(id, 'edit');
    setFocusSettingsFor(id);
  };
  const blockPanel = open ? (
    <div data-block-panel="" className={inspectorSlot === undefined ? 'col-span-12 sm:pl-9' : 'min-w-0'}>
      <div className="flex items-start justify-between gap-2 rounded-md bg-white px-2 py-1 text-slate-900">
        <h3 ref={settingsHeading} tabIndex={-1} className="min-w-0 break-words text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500">
          {outlineLabel(open)}
        </h3>
        <Button type="button" size="sm" variant="ghost" aria-label="Close block settings" onClick={() => {
          canvasHeading.current?.focus();
          setOpenId(null, 'clear');
        }}>Close</Button>
      </div>
      <BlockSettings component={open} pages={pages} products={products} onChange={handleUpdate} />
    </div>
  ) : null;

  const handleToggle = (id: string) => {
    if (openId === id) {
      setOpenId(null, 'clear');
      return;
    }
    setOpenId(id, 'edit');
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
      className="w-full rounded-xl border border-slate-200 p-2 shadow-sm transition-colors duration-300 sm:p-4"
      style={{ backgroundColor: theme.backgroundColor, color: theme.textColor }}
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 ref={canvasHeading} tabIndex={-1} className="scroll-mt-24 break-words rounded-md bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">{heading}</h2>
      </div>
      {outlineSlot && createPortal(
        components.length === 0
          ? <p className="p-3 text-sm text-slate-600">Add a block from the library to get started.</p>
          : <ol aria-label="Page blocks" className="space-y-1 p-2">
            {components.map((component, index) => (
              <li key={component.id}>
                <button type="button" aria-current={component.id === openId ? 'true' : undefined}
                  className="w-full break-words rounded-md px-2 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-[current=true]:bg-blue-100 aria-[current=true]:font-semibold"
                  onClick={() => selectFromOutline(component.id)}>
                  {`${index + 1}. ${outlineLabel(component)}`}
                </button>
              </li>
            ))}
          </ol>,
        outlineSlot,
      )}
      {inspectorSlot && createPortal(blockPanel, inspectorSlot)}
      {removed && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md bg-white p-2 text-slate-900">
          <p role="status">{`Removed ${removed.name}.`}</p>
          <Button ref={undoButton} type="button" variant="outline" disabled={atLimit} onClick={() => {
            onChange([...components.slice(0, removed.index), removed.block, ...components.slice(removed.index)]);
            setMoveMessage(`Restored ${removed.name}.`);
            canvasHeading.current?.focus();
            setRemoved(null);
          }}>Undo removal</Button>
        </div>
      )}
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
                  store={store}
                  products={products}
                  productsLoading={productsLoading}
                  pages={pages}
                  basePath={basePath}
                  name={nameOf(comp)}
                  lifted={keyboard.liftedId === comp.id}
                  handleProps={keyboard.handleProps(comp)}
                  isOpen={openId === comp.id}
                  onToggle={handleToggle}
                  onSelect={(id) => setOpenId(id, 'edit')}
                  onResize={handleResize}
                  onRemove={handleRemove}
                  canMoveUp={index > 0}
                  canMoveDown={index < shown.length - 1}
                  onMove={(direction) => move(comp, direction)}
                />,
                // The settings panel is its own full-width grid row after the last
                // block of the open block's row, so it never splits a shared row and
                // narrow blocks still get a roomy editor. It is not a sortable cell,
                // so it can never be dragged.
                inspectorSlot === undefined && open && index === panelAfter
                  ? <React.Fragment key={`settings-${open.id}`}>{blockPanel}</React.Fragment>
                  : null,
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
                store={store}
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
      <div role="status" className="sr-only">{moveMessage}</div>
    </div>
  );
};
