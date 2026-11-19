'use client';

import React, { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { useAuthHydrated } from '@/hooks/useAuthHydrated';
import { SiteHeader } from '@/components/site/SiteHeader';
import { LandingPage } from '@/components/site/LandingPage';
import type { WalletState } from '@/components/site/WalletButton';
import { Canvas } from '@/components/builder/Canvas';
import { ThemeEditor } from '@/components/builder/ThemeEditor';
import { StoreSettingsDialog } from '@/components/builder/StoreSettingsDialog';
import { PageSwitcher } from '@/components/builder/PageSwitcher';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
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
import { useOrders } from '@/hooks/useOrders';
import { useIssueCount } from '@/hooks/useIssueCount';
import { useAutoSavePreference } from '@/hooks/useAutoSavePreference';
import { SaveControls } from '@/components/builder/SaveControls';
import { SidebarToggle } from '@/components/builder/SidebarToggle';
import { useSidebarCollapsedPreference } from '@/hooks/useSidebarCollapsedPreference';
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

  // False until the stored session has been read: until then neither the
  // landing page nor the builder shows, so a connected owner never sees the
  // landing page flash.
  const storageReady = useAuthHydrated();

  const { connectFreighter, handleDisconnect, isLoading, error, sessionReady, needsVerification } = useStellarWallet(storageReady);
  const hydrated = storageReady && sessionReady;
  // One wallet state for the header and the landing page's calls to action, so
  // a loading state or an error shows in both.
  const wallet: WalletState = {
    isConnected,
    publicKey,
    isLoading,
    error,
    onConnect: () => { void connectFreighter(); },
    onDisconnect: () => { void handleDisconnect(); },
    needsVerification,
  };

  // After a disconnect the wallet chip (and its menu) is gone, so focus would be
  // lost: move it to the main region. Not on the first render, nor on connect.
  const mainRef = useRef<HTMLElement>(null);
  const wasConnected = useRef(isConnected);
  useEffect(() => {
    // preventScroll: focusing would otherwise scroll the header out of view.
    if (wasConnected.current && !isConnected) mainRef.current?.focus({ preventScroll: true });
    wasConnected.current = isConnected;
  }, [isConnected]);
  // Single owner of the draft (components, theme, pages, navigation), shared by ThemeEditor
  // (sidebar) and Canvas. Both must read and save the SAME copy: with separate
  // hook instances, a theme edit would persist stale components (deleting
  // blocks) and a canvas edit would persist a stale theme (reverting presets).
  const [autoSave, setAutoSave] = useAutoSavePreference();
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsedPreference();
  // The element at the end of the sidebar that the canvas renders its palette into.
  const [paletteSlot, setPaletteSlot] = useState<HTMLElement | null>(null);
  // From xl, floating library and settings panels sit above the workspace.
  const wide = useWideLayout();
  const layoutHook = useStoreLayout(hydrated && isConnected ? publicKey : null, { autoSave });
  // Single owner of products state, shared by ProductManager (sidebar) and
  // every PRODUCT_GRID and PRODUCT_ROW block on the canvas and the product row's settings, so the preview stays in sync.
  const productsHook = useProducts(hydrated && isConnected ? publicKey : null);
  const ordersHook = useOrders(hydrated && isConnected ? publicKey : null);
  // Issues with something unread for the owner; the toolbar links to them only when there are some.
  const unreadIssues = useIssueCount(hydrated && isConnected ? publicKey : null).unread;
  const contactCountHook = useContactSubmissionCount(hydrated && isConnected ? publicKey : null);
  const newsletterCountHook = useNewsletterSubscriberCount(hydrated && isConnected ? publicKey : null);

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

  const publishPanel = (
    <PublishPanel
      publicKey={publicKey!}
      flushDraft={layoutHook.flushSaves}
      canPublish={!layoutHook.isLoading && !layoutHook.loadError}
      previewSlug={activePage?.slug}
    />
  );
  // Hidden until the saved layout has loaded: saving a theme or pages before
  // then would persist the not-yet-loaded (empty) draft.
  const settingsReady = !layoutHook.isLoading && !layoutHook.loadError;
  const storeSettings = settingsReady ? (
    <StoreSettingsDialog
      pages={<PageManager draft={draft} activePageId={activePageId} onSelect={setSelectedPageId} onChange={layoutHook.updateDraft} />}
      navigation={<NavigationEditor navigation={layoutHook.navigation} pages={layoutHook.pages} onChange={(navigation) => layoutHook.updateDraft({ navigation })} />}
      theme={<ThemeEditor theme={layoutHook.theme} onChange={(theme) => layoutHook.updateDraft({ theme })} />}
      dashboard={
        <DashboardSummary
          productCount={productsHook.products.length}
          contactSubmissionCount={contactCountHook.count}
          newsletterSubscriberCount={newsletterCountHook.count}
          isLoading={contactCountHook.isLoading || newsletterCountHook.isLoading || productsHook.isLoading}
        />
      }
    />
  ) : null;

  const header = (
    <SiteHeader
      wallet={wallet}
      ready={hydrated}
      darkMode={darkMode}
      onToggleDarkMode={() => setDarkMode((d) => !d)}
      wide={wide && hydrated && isConnected}
    />
  );

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 transition-colors duration-300">
        {header}
        <main id="main" ref={mainRef} tabIndex={-1} aria-busy="true" className="focus:outline-none" />
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-white dark:bg-slate-950 transition-colors duration-300">
        {header}
        <main id="main" ref={mainRef} tabIndex={-1} className="focus:outline-none">
          <LandingPage wallet={wallet} />
        </main>
        <footer className="border-t border-slate-200 px-4 py-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
          SoroCart: a store builder on the Stellar network.
        </footer>
        <Toaster />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 transition-colors duration-300">
      {header}
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className={`py-12 px-4 focus:outline-none${wide ? ' xl:px-6' : ''}`}
      >
      <div className={wide ? 'max-w-6xl xl:max-w-none mx-auto' : 'max-w-6xl mx-auto'}>
        <h1 className="sr-only">SoroCart builder</h1>
        {layoutHook && (
          <div>
          <div className={wide ? 'pointer-events-none fixed left-6 top-[4.5rem] z-30 [&>button]:pointer-events-auto' : 'mb-4'}>
            <SidebarToggle collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} controls="builder-sidebar" />
          </div>
          <div data-builder-workspace className={wide ? 'relative' : 'grid grid-cols-1 lg:grid-cols-12 gap-8'}>
            {/* Hidden panels cannot be tabbed into. Desktop panels float above the
                workspace and scroll independently below the persistent toggles. */}
            <div
              id="builder-sidebar"
              hidden={sidebarCollapsed}
              className={wide
                ? `${sidebarCollapsed ? 'hidden' : 'flex'} fixed bottom-4 left-6 top-[7.5rem] z-20 w-72 min-w-0 flex-col overflow-y-auto overscroll-y-contain rounded-xl bg-card shadow-xl shadow-slate-900/15 ring-1 ring-slate-900/10`
                : `${sidebarCollapsed ? 'hidden' : 'flex'} lg:col-span-3 flex-col gap-8 lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto`}
            >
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
                    <div className={`mb-3 flex flex-wrap items-center justify-between gap-2${wide && !sidebarCollapsed ? ' pl-[19rem]' : ''}`}>
                      <h3 ref={editingHeading} tabIndex={-1} className="text-lg font-semibold text-slate-800 dark:text-white focus:outline-none">
                        Editing: {activePage ? activePage.title : 'Home'}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {!storeIsEmpty && (
                          <StartingPoint ready={draftReady} isEmpty={false} onApply={applyTemplate} canAddSamples={canAddSamples} focusAfterApply={editingHeading} />
                        )}
                        {storeSettings}
                        <Link href="/products" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                          Products{!productsHook.isLoading ? ` (${productsHook.products.length})` : ''}
                        </Link>
                        <Link href="/orders" title="Pending orders" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                          Orders{!ordersHook.isLoading && ordersHook.pendingCount > 0 ? ` (${ordersHook.pendingCount})` : ''}
                        </Link>
                        {unreadIssues > 0 && (
                          <Link href="/orders?filter=issues" title="Issues with new messages" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                            {`Issues (${unreadIssues})`}
                          </Link>
                        )}
                        <Link href="/discounts" className={buttonVariants({ variant: 'outline', size: 'sm' })}>Discounts</Link>
                        {publishPanel}
                      </div>
                    </div>
                    <PageSwitcher pages={layoutHook.pages} activePageId={activePageId} onSelect={setSelectedPageId} />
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
                  insetPanelLeft={wide && !sidebarCollapsed}
                  onSelect={(id) => {
                    setSelectedId(id);
                  }}
                />
                </>
              )}
            </div>
          </div>
          </div>
        )}

      </div>
      </main>
      <Toaster />
    </div>
  );
}
