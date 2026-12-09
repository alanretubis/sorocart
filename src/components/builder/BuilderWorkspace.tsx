'use client';

import { useState, type ReactNode, type Ref } from 'react';
import { Blocks, ListTree } from 'lucide-react';
import { Button } from '@/components/ui/button';

const LIBRARY_ID = 'builder-sidebar';

export function BuilderWorkspace({ wide, sidebarCollapsed, onToggleSidebar, paletteRef, outlineRef, inspectorRef, inspectorOpen, toolbar, children }: {
  wide: boolean;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  paletteRef: Ref<HTMLDivElement>;
  outlineRef: Ref<HTMLDivElement>;
  inspectorRef: Ref<HTMLDivElement>;
  inspectorOpen: boolean;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [navigatorTab, setNavigatorTab] = useState<'blocks' | 'outline'>('blocks');
  const libraryDisplay = `${blocksOpen ? 'flex' : 'hidden'} ${sidebarCollapsed ? 'lg:hidden' : 'lg:flex'}`;
  const columns = sidebarCollapsed
    ? `lg:grid-cols-1 ${inspectorOpen ? 'xl:grid-cols-[minmax(0,1fr)_17rem]' : ''}`
    : `lg:grid-cols-[17rem_minmax(0,1fr)] ${inspectorOpen ? 'xl:grid-cols-[17rem_minmax(0,1fr)_17rem]' : ''}`;

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-2 lg:z-30">
        <Button type="button" variant="outline" className="h-10 lg:hidden" aria-controls={LIBRARY_ID} aria-expanded={blocksOpen} onClick={() => setBlocksOpen(!blocksOpen)}>
          <Blocks aria-hidden="true" />{blocksOpen ? 'Hide blocks' : 'Blocks'}
        </Button>
        <Button type="button" variant="outline" className="hidden h-9 lg:inline-flex" aria-label={sidebarCollapsed ? 'Show Blocks' : 'Hide Blocks'} aria-controls={LIBRARY_ID} aria-expanded={!sidebarCollapsed} onClick={onToggleSidebar}>
          <Blocks aria-hidden="true" /> Blocks
        </Button>
        {toolbar}
      </div>
      <div data-builder-workspace className={`min-w-0 gap-3 lg:grid ${columns}`}>
        <aside id={LIBRARY_ID} aria-label="Builder navigator" className={`${libraryDisplay} mb-3 max-h-[55dvh] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:sticky lg:top-20 lg:mb-0 lg:max-h-[calc(100dvh-6rem)] lg:self-start dark:border-slate-700`}>
          <div role="group" aria-label="Navigator view" className="flex shrink-0 gap-1 border-b border-slate-200 p-2 text-slate-900">
            <Button type="button" size="sm" variant={navigatorTab === 'blocks' ? 'secondary' : 'ghost'} aria-pressed={navigatorTab === 'blocks'} onClick={() => setNavigatorTab('blocks')}>
              <Blocks aria-hidden="true" /> Library
            </Button>
            <Button type="button" size="sm" variant={navigatorTab === 'outline' ? 'secondary' : 'ghost'} aria-pressed={navigatorTab === 'outline'} onClick={() => setNavigatorTab('outline')}>
              <ListTree aria-hidden="true" /> Outline
            </Button>
          </div>
          <div data-library-scroll="" className="min-h-0 overflow-y-auto overscroll-y-contain">
            <div hidden={navigatorTab !== 'blocks'} ref={paletteRef} />
            {navigatorTab === 'outline' && <div ref={outlineRef} />}
          </div>
        </aside>
        <div className="min-w-0">{children}</div>
        {wide && (
          <aside id="builder-settings" aria-label="Block inspector" hidden={!inspectorOpen}
            className="sticky top-20 max-h-[calc(100dvh-6rem)] min-w-0 self-start overflow-auto overscroll-y-contain rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            <div ref={inspectorRef} />
          </aside>
        )}
      </div>
    </div>
  );
}
