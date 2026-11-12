'use client';

import React, { useState, useEffect, useRef } from 'react';
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline';
import { toast } from 'sonner';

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
import type { ApplyOptions } from '@/components/builder/TemplatePicker';
import type { SampleProduct } from '@/lib/templates';
import { Toaster } from '@/components/ui/sonner';
import { HOME_PAGE_ID } from '@/lib/storeContent';
import { StoreComponent, StoreDraft } from '@/types/store';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { useProducts } from '@/hooks/useProducts';
import { useAutoSavePreference } from '@/hooks/useAutoSavePreference';
import { SaveControls } from '@/components/builder/SaveControls';
import { SidebarToggle } from '@/components/builder/SidebarToggle';
import { PaneToggle } from '@/components/builder/PaneToggle';
import { useSidebarCollapsedPreference } from '@/hooks/useSidebarCollapsedPreference';
import { SETTINGS_COLLAPSED_STORAGE_KEY, useCollapsedPreference } from '@/hooks/useCollapsedPreference';
import { useWideLayout } from '@/hooks/useWideLayout';
import { useContactSubmissionCount } from '@/hooks/useContactSubmissionCount';
import { useNewsletterSubscriberCount } from '@/hooks/useNewsletterSubscriberCount';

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
  // From xl the builder has three panes: library, canvas, and a right pane with
  // the selected block's settings (or the store sections when none is selected).
  const wide = useWideLayout();
  const [settingsCollapsed, setSettingsCollapsed] = useCollapsedPreference(SETTINGS_COLLAPSED_STORAGE_KEY);
  // The element in the right pane that the canvas renders block settings into.
  const [settingsSlot, setSettingsSlot] = useState<HTMLElement | null>(null);
  const layoutHook = useStoreLayout(isConnected ? publicKey : null, { autoSave });
  // Single owner of products state, shared by ProductManager (sidebar) and
  // every PRODUCT_GRID and PRODUCT_ROW block on the canvas and the product row's settings, so the preview stays in sync.
  const productsHook = useProducts(isConnected ? publicKey : null);
  const contactCountHook = useContactSubmissionCount(isConnected ? publicKey : null);
  const newsletterCountHook = useNewsletterSubscriberCount(isConnected ? publicKey : null);

  // The page being edited. A page that is gone (deleted, or missing after the
  // draft changed) falls back to Home, so nothing ever indexes a missing page.
  const [selectedPageId, setSelectedPageId] = useState(HOME_PAGE_ID);
  const activePage = layoutHook.pages.find((p) => p.id === selectedPageId);
  const activePageId = activePage ? activePage.id : HOME_PAGE_ID;
  const activeComponents = activePage ? activePage.components : layoutHook.components;

  // The selected block (its settings are open). Owned here, in every layout, so
  // crossing the xl breakpoint keeps the same block selected. A selection that
  // is not on the active page counts as none, so the right pane never shows
  // stale settings, and the effects below drop it for good.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectionOnPage = selectedId !== null && activeComponents.some((c) => c.id === selectedId);
  const selection = selectionOnPage ? selectedId : null;

  useEffect(() => {
    setSelectedId(null);
  }, [activePageId]);

  useEffect(() => {
    if (selectedId !== null && !selectionOnPage) setSelectedId(null);
  }, [selectedId, selectionOnPage]);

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

  // Samples are offered only into a loaded store with no products, so they
  // never duplicate or mix with the owner's own.
  const canAddSamples = draftReady && !productsHook.isLoading && productsHook.products.length === 0;

  // True while sample products are being created, so a second Apply (or a
  // double click) cannot create them twice.
  const addingSamples = useRef(false);
  // The wallet connected now, read by addSamples between awaits: samples for
  // one wallet must never land in another's store.
  const currentKey = useRef(publicKey);
  currentKey.current = publicKey;

  // Creates the applied template's samples after the draft is saved, so a
  // failure never blocks the template. The server is asked first: the list on
  // screen may be stale, and samples must never mix with the owner's products.
  // Best effort: every sample is tried, nothing is rolled back, and the owner
  // is told plainly what happened.
  const addSamples = async (owner: string, samples: readonly SampleProduct[]) => {
    addingSamples.current = true;
    try {
      let existing: unknown;
      try {
        const res = await fetch(`/api/store/products?publicKey=${owner}`);
        existing = res.ok ? ((await res.json()) as { products?: unknown }).products : undefined;
      } catch {
        existing = undefined;
      }
      if (currentKey.current !== owner) {
        toast('Sample products were not added because you switched wallets.');
        return;
      }
      if (!Array.isArray(existing)) {
        toast('Template applied, but sample products could not be added.');
        return;
      }
      if (existing.length > 0) {
        toast('Template applied. Sample products were not added because your store already has products.');
        return;
      }
      let failed = 0;
      for (let i = 0; i < samples.length; i++) {
        if (currentKey.current !== owner) {
          const added = i - failed;
          toast(
            added === 0
              ? 'Sample products were not added because you switched wallets.'
              : `Added ${added} of ${samples.length} sample products before you switched wallets. The rest were not added.`,
          );
          return;
        }
        try {
          await productsHook.addProduct(samples[i]);
        } catch {
          failed += 1;
        }
      }
      if (failed > 0) toast('Template applied, but some sample products could not be added.');
      else toast(`Added ${samples.length} sample ${samples.length === 1 ? 'product' : 'products'}`);
    } finally {
      addingSamples.current = false;
    }
  };

  // A template replaces the whole draft in one update, so it is one save.
  const applyTemplate = (next: StoreDraft, options: ApplyOptions) => {
    layoutHook.updateDraft({ components: next.components, theme: next.theme, pages: next.pages, navigation: next.navigation });
    setSelectedPageId(HOME_PAGE_ID);
    if (options.withSamples && canAddSamples && options.samples.length > 0 && publicKey) {
      if (addingSamples.current) toast('Sample products are still being added. Try again in a moment.');
      else void addSamples(publicKey, options.samples);
    }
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

  // Built once and placed in the sidebar (narrow) or the right pane (wide), so
  // the same hook results feed both. Publish is separate: wide screens pin it above
  // the settings while the other sections swap with them.
  const publishPanel = (
    <PublishPanel
      publicKey={publicKey!}
      flushDraft={layoutHook.flushSaves}
      canPublish={!layoutHook.isLoading && !layoutHook.loadError}
      previewSlug={activePage?.slug}
    />
  );
  const storeSections = (
    <>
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
        newsletterSubscriberCount={newsletterCountHook.count}
        isLoading={contactCountHook.isLoading || newsletterCountHook.isLoading || productsHook.isLoading}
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
    </>
  );

  // Every class a literal: the columns follow which panes are open.
  const wideColumns = sidebarCollapsed
    ? (settingsCollapsed ? 'xl:grid-cols-1' : 'xl:grid-cols-[minmax(0,1fr)_22rem]')
    : (settingsCollapsed ? 'xl:grid-cols-[18rem_minmax(0,1fr)]' : 'xl:grid-cols-[18rem_minmax(0,1fr)_22rem]');

  return (
    <div className={`min-h-screen bg-slate-50 dark:bg-slate-900 py-12 px-4 transition-colors duration-300${wide ? ' xl:px-6' : ''}`}>
      <div className={wide ? 'max-w-6xl xl:max-w-none mx-auto' : 'max-w-6xl mx-auto'}>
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
          <div className={wide ? 'mb-4 flex items-center justify-between gap-2' : 'mb-4'}>
            <SidebarToggle collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} controls="builder-sidebar" />
            {wide && (
              <PaneToggle
                collapsed={settingsCollapsed}
                onToggle={() => setSettingsCollapsed(!settingsCollapsed)}
                controls="builder-settings"
                label="settings panel"
                side="right"
              />
            )}
          </div>
          <div className={wide ? `grid grid-cols-1 gap-6 ${wideColumns}` : 'grid grid-cols-1 lg:grid-cols-12 gap-8'}>
            {/* Hidden (not just collapsed) so nothing inside can be tabbed to. On wide
                screens it scrolls on its own, so the palette at its end stays reachable;
                the 70vh cap keeps its drag grips out of the auto-scroll zone. From xl
                it holds the library only. */}
            <div
              id="builder-sidebar"
              hidden={sidebarCollapsed}
              className={wide
                ? `${sidebarCollapsed ? 'hidden' : 'flex'} min-w-0 flex-col gap-8 lg:sticky lg:top-4 lg:self-start lg:max-h-[70vh] lg:overflow-y-auto`
                : `${sidebarCollapsed ? 'hidden' : 'flex'} lg:col-span-3 flex-col gap-8 lg:sticky lg:top-4 lg:self-start lg:max-h-[70vh] lg:overflow-y-auto`}
            >
              {!wide && publishPanel}
              {!wide && storeSections}
              <div ref={setPaletteSlot} />
            </div>
            <div className={wide ? 'min-w-0' : sidebarCollapsed ? 'lg:col-span-12' : 'lg:col-span-9'}>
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
                    {storeIsEmpty && <StartingPoint ready={draftReady} isEmpty onApply={applyTemplate} canAddSamples={canAddSamples} focusAfterApply={editingHeading} />}
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 ref={editingHeading} tabIndex={-1} className="text-lg font-semibold text-slate-800 dark:text-white focus:outline-none">
                        Editing: {activePage ? activePage.title : 'Home'}
                      </h3>
                      {!storeIsEmpty && (
                        <StartingPoint ready={draftReady} isEmpty={false} onApply={applyTemplate} canAddSamples={canAddSamples} focusAfterApply={editingHeading} />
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
                  selectedId={selection}
                  onSelect={(id, reason) => {
                    // Edit or a click on a block must show its settings, even in a pane the
                    // owner collapsed; a block added from the library leaves it alone.
                    if (wide && settingsCollapsed && id !== null && (reason === 'edit' || reason === 'click')) setSettingsCollapsed(false);
                    setSelectedId(id);
                  }}
                  settingsSlot={wide ? settingsSlot : undefined}
                />
                </>
              )}
            </div>
            {wide && (
              // Hidden like the sidebar, so a collapsed pane cannot be tabbed into.
              <div
                id="builder-settings"
                hidden={settingsCollapsed}
                className={`${settingsCollapsed ? 'hidden' : 'flex'} min-w-0 flex-col gap-8 xl:sticky xl:top-4 xl:self-start xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto`}
              >
                {/* Pinned above the settings so it is visible with or without a selection. */}
                {publishPanel}
                {/* Always rendered, so it exists before the first selection and the
                    canvas can move focus to the panel header when Edit opens it. */}
                <div
                  ref={setSettingsSlot}
                  data-settings-slot=""
                  hidden={selection === null}
                  className={selection === null ? 'hidden' : 'block'}
                />
                {/* Hidden rather than unmounted, so the sections keep their state. */}
                <div
                  hidden={selection !== null}
                  className={`${selection !== null ? 'hidden' : 'flex'} flex-col gap-8`}
                >
                  {storeSections}
                </div>
              </div>
            )}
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
