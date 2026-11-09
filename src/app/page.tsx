'use client';

import React, { useState, useEffect, useRef } from 'react';
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { Canvas } from '@/components/builder/Canvas';
import { ThemeEditor } from '@/components/builder/ThemeEditor';
import { ProductManager } from '@/components/builder/ProductManager';
import { DashboardSummary } from '@/components/builder/DashboardSummary';
import { SaveErrorBanner } from '@/components/builder/SaveErrorBanner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PublishPanel } from '@/components/builder/PublishPanel';
import { NavigationEditor } from '@/components/builder/NavigationEditor';
import { PageManager } from '@/components/builder/PageManager';
import { StartingPoint, isEmptyDraft } from '@/components/builder/StartingPoint';
import { Toaster } from '@/components/ui/sonner';
import { HOME_PAGE_ID } from '@/lib/storeContent';
import { StoreComponent, StoreDraft } from '@/types/store';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { useProducts } from '@/hooks/useProducts';
import { useAutoSavePreference } from '@/hooks/useAutoSavePreference';
import { SaveControls } from '@/components/builder/SaveControls';
import { SidebarToggle } from '@/components/builder/SidebarToggle';
import { useSidebarCollapsedPreference } from '@/hooks/useSidebarCollapsedPreference';
import { useContactSubmissionCount } from '@/hooks/useContactSubmissionCount';

export default function Home() {
  const { publicKey, isConnected } = useAuthStore();
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark'); else root.classList.remove('dark');
  }, [darkMode]);

  useEffect(() => {
    useAuthStore.persist.rehydrate();
  }, []);

  const { connectFreighter, handleDisconnect, isLoading, error } = useStellarWallet();
  // Single owner of the draft (components, theme, pages, navigation), shared by ThemeEditor
  // (sidebar) and Canvas. Both must read and save the SAME copy: with separate
  // hook instances, a theme edit would persist stale components (deleting
  // blocks) and a canvas edit would persist a stale theme (reverting presets).
  const [autoSave, setAutoSave] = useAutoSavePreference();
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsedPreference();
  // The element at the end of the sidebar that the canvas renders its palette into.
  const [paletteSlot, setPaletteSlot] = useState<HTMLElement | null>(null);
  const layoutHook = useStoreLayout(isConnected ? publicKey : null, { autoSave });
  // Single owner of products state, shared by ProductManager (sidebar) and
  // every PRODUCT_GRID block on the canvas so the preview stays in sync.
  const productsHook = useProducts(isConnected ? publicKey : null);
  const contactCountHook = useContactSubmissionCount(isConnected ? publicKey : null);

  // The page being edited. A page that is gone (deleted, or missing after the
  // draft changed) falls back to Home, so nothing ever indexes a missing page.
  const [selectedPageId, setSelectedPageId] = useState(HOME_PAGE_ID);
  const activePage = layoutHook.pages.find((p) => p.id === selectedPageId);
  const activePageId = activePage ? activePage.id : HOME_PAGE_ID;
  const activeComponents = activePage ? activePage.components : layoutHook.components;

  useEffect(() => {
    setSelectedPageId(HOME_PAGE_ID);
  }, [publicKey]);

  useEffect(() => {
    if (!layoutHook.isLoading && selectedPageId !== activePageId) setSelectedPageId(HOME_PAGE_ID);
  }, [layoutHook.isLoading, selectedPageId, activePageId]);

  const draft: StoreDraft = {
    components: layoutHook.components,
    theme: layoutHook.theme,
    pages: layoutHook.pages,
    navigation: layoutHook.navigation,
  };

  const storeIsEmpty = isEmptyDraft(draft);
  // The starting point may only act on the owner's loaded draft.
  const draftReady = !layoutHook.isLoading && !layoutHook.loadError;
  const editingHeading = useRef<HTMLHeadingElement>(null);

  // A template replaces the whole draft in one update, so it is one save.
  const applyTemplate = (next: StoreDraft) => {
    layoutHook.updateDraft({ components: next.components, theme: next.theme, pages: next.pages, navigation: next.navigation });
    setSelectedPageId(HOME_PAGE_ID);
  };

  const handleCanvasChange = (components: StoreComponent[]) => {
    if (!activePage) {
      layoutHook.updateDraft({ components });
    } else {
      layoutHook.updateDraft({
        pages: layoutHook.pages.map((p) => (p.id === activePage.id ? { ...p, components } : p)),
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 py-12 px-4 transition-colors duration-300">
      <div className="max-w-6xl mx-auto">
        {/* Header with dark mode toggle */}
        <header className="flex items-center justify-between mb-8">
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">SoroCart Builder</h2>
          <button
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 rounded-full bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 transition"
            aria-label="Toggle dark mode"
          >
            {darkMode ? <SunIcon className="h-5 w-5 text-yellow-400" /> : <MoonIcon className="h-5 w-5 text-slate-800" />}
          </button>
        </header>

        <h1 className="text-5xl font-extrabold text-slate-900 dark:text-white mb-4">SoroCart</h1>
        <p className="text-xl text-slate-600 dark:text-slate-400 max-w-2xl">
          The decentralized drag-and-drop store creator powered by the Stellar Network.
        </p>

        <div className="mt-8">
          {!isConnected ? (
            <div>
              <button
                onClick={() => { connectFreighter(); }}
                disabled={isLoading}
                className="px-8 py-3 bg-blue-600 text-white rounded-full font-semibold hover:bg-blue-700 transition-all shadow-lg disabled:bg-blue-400"
              >
                {isLoading ? 'Connecting...' : 'Connect Freighter Wallet'}
              </button>
              {error && (
                <p className="mt-2 text-sm text-red-500">{error}</p>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-4 p-3 bg-white dark:bg-slate-800 rounded-full shadow-sm border border-slate-200 dark:border-slate-700">
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Connected:</span>
              <span className="font-mono text-xs text-slate-800 dark:text-slate-200">{publicKey?.slice(0, 6)}...{publicKey?.slice(-6)}</span>
              <button onClick={handleDisconnect} className="text-sm text-red-500 hover:text-red-700 font-medium ml-2">
                Disconnect
              </button>
            </div>
          )}
        </div>

        {isConnected && layoutHook && (
          <div className="mt-8">
          <div className="mb-4">
            <SidebarToggle collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} controls="builder-sidebar" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Hidden (not just collapsed) so nothing inside can be tabbed to. On wide
                screens it scrolls on its own, so the palette at its end stays reachable. */}
            <div
              id="builder-sidebar"
              hidden={sidebarCollapsed}
              className={`${sidebarCollapsed ? 'hidden' : 'flex'} lg:col-span-3 flex-col gap-8 lg:sticky lg:top-4 lg:self-start lg:max-h-[70vh] lg:overflow-y-auto`}
            >
              <PublishPanel
                publicKey={publicKey!}
                flushDraft={layoutHook.flushSaves}
                canPublish={!layoutHook.isLoading && !layoutHook.loadError}
                previewSlug={activePage?.slug}
              />
              {!layoutHook.isLoading && !layoutHook.loadError && (
                <PageManager
                  draft={draft}
                  activePageId={activePageId}
                  onSelect={setSelectedPageId}
                  onChange={layoutHook.updateDraft}
                />
              )}
              {!layoutHook.isLoading && !layoutHook.loadError && (
                <NavigationEditor
                  navigation={layoutHook.navigation}
                  pages={layoutHook.pages}
                  onChange={(navigation) => layoutHook.updateDraft({ navigation })}
                />
              )}
              <DashboardSummary
                productCount={productsHook.products.length}
                contactSubmissionCount={contactCountHook.count}
                isLoading={contactCountHook.isLoading || productsHook.isLoading}
              />
              {/* Hidden until the saved layout has loaded: saving a theme before
                  then would persist the not-yet-loaded (empty) components. */}
              {!layoutHook.isLoading && !layoutHook.loadError && (
                <ThemeEditor theme={layoutHook.theme} onChange={(theme) => layoutHook.updateDraft({ theme })} />
              )}
              <ProductManager
                products={productsHook.products}
                isLoading={productsHook.isLoading}
                addProduct={productsHook.addProduct}
                removeProduct={productsHook.removeProduct}
              />
              <div ref={setPaletteSlot} />
            </div>
            <div className={sidebarCollapsed ? 'lg:col-span-12' : 'lg:col-span-9'}>
              {layoutHook.loadError ? (
                <Alert variant="destructive" className="w-full max-w-4xl mx-auto text-center">
                  <p className="mb-4">We couldn&apos;t load your store. Your saved draft hasn&apos;t been changed.</p>
                  <Button type="button" onClick={layoutHook.retryLoad}>
                    Try again
                  </Button>
                </Alert>
              ) : (
                <>
                <SaveErrorBanner message={layoutHook.saveError} onRetry={() => { void layoutHook.flushSaves(); }} />
                {!layoutHook.isLoading && (
                  <>
                    <SaveControls
                      autoSave={autoSave}
                      onAutoSaveChange={setAutoSave}
                      hasUnsavedChanges={layoutHook.hasUnsavedChanges}
                      isSaving={layoutHook.isSaving}
                      onSave={() => { void layoutHook.flushSaves(); }}
                    />
                    {storeIsEmpty && <StartingPoint ready={draftReady} isEmpty onApply={applyTemplate} focusAfterApply={editingHeading} />}
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 ref={editingHeading} tabIndex={-1} className="text-lg font-semibold text-slate-800 dark:text-white focus:outline-none">
                        Editing: {activePage ? activePage.title : 'Home'}
                      </h3>
                      {!storeIsEmpty && (
                        <StartingPoint ready={draftReady} isEmpty={false} onApply={applyTemplate} focusAfterApply={editingHeading} />
                      )}
                    </div>
                  </>
                )}
                <Canvas
                  key={activePageId}
                  publicKey={publicKey!}
                  components={activeComponents}
                  onChange={handleCanvasChange}
                  theme={layoutHook.theme}
                  pages={layoutHook.pages}
                  isLoading={layoutHook.isLoading}
                  products={productsHook.products}
                  productsLoading={productsHook.isLoading}
                  paletteSlot={paletteSlot}
                />
                </>
              )}
            </div>
          </div>
          </div>
        )}

        {!isConnected && (
          <div className="mt-20 text-center">
            <p className="text-slate-400 text-sm italic">Please connect your wallet to start building your store.</p>
          </div>
        )}
      </div>
      <Toaster />
    </div>
  );
}
