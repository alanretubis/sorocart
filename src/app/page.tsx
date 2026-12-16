'use client';

import React, { Suspense, useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { useAuthHydrated } from '@/hooks/useAuthHydrated';
import { SiteHeader } from '@/components/site/SiteHeader';
import { LandingPage } from '@/components/site/LandingPage';
import { LegalLinks } from '@/components/site/LegalPage';
import { PricingLink } from '@/components/site/PricingLink';
import type { WalletState } from '@/components/site/WalletButton';
import { UploadsProvider } from '@/components/builder/uploads/UploadsProvider';
import { Canvas } from '@/components/builder/Canvas';
import { IdentityEditor } from '@/components/builder/IdentityEditor';
import { StorefrontSettings } from '@/components/builder/StorefrontSettings';
import { StoreSettingsDialog } from '@/components/builder/StoreSettingsDialog';
import { PageSwitcher } from '@/components/builder/PageSwitcher';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { DashboardSummary } from '@/components/builder/DashboardSummary';
import { MerchantBilling } from '@/components/builder/MerchantBilling';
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
import { StoreMenu } from '@/components/builder/StoreMenu';
import { BuilderWorkspace } from '@/components/builder/BuilderWorkspace';
import { useSidebarCollapsedPreference } from '@/hooks/useSidebarCollapsedPreference';
import { useWideLayout } from '@/hooks/useWideLayout';
import { useContactSubmissionCount } from '@/hooks/useContactSubmissionCount';
import { useNewsletterSubscriberCount } from '@/hooks/useNewsletterSubscriberCount';
import { isStoreList, ownerHref, useSelectedStore, type StoreSummary } from '@/hooks/useSelectedStore';
import { StoreSwitcher } from '@/components/builder/StoreSwitcher';
import { StoreNotFound } from '@/components/builder/StoreNotFound';
import { LoadFailed } from '@/components/builder/LoadFailed';
import { UnsavedChangesDialog } from '@/components/builder/UnsavedChangesDialog';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';
import { OwnerPageFallback } from '@/components/site/OwnerPageFallback';
import { AccountNotice } from '@/components/site/AccountNotice';

// The builder reads the selected store from the URL (?store=), which needs a Suspense boundary.
export default function Home() {
  return (
    <Suspense fallback={<OwnerPageFallback />}>
      <Builder />
    </Suspense>
  );
}

function Builder() {
  const { account, publicKey, isConnected } = useAuthStore();
  // The signed-in account: owner data is keyed by it, so linking a wallet keeps everything on screen.
  const ownerKey = account?.id ?? null;
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark'); else root.classList.remove('dark');
  }, [darkMode]);

  // False until the stored session has been read: until then neither the
  // landing page nor the builder shows, so a connected owner never sees the
  // landing page flash.
  const storageReady = useAuthHydrated();

  const { connectFreighter, connectWallet, wallets, verifyWallet, handleDisconnect, refreshSession, isLoading, error, sessionReady, needsVerification } = useStellarWallet(storageReady);
  const hydrated = storageReady && sessionReady;
  // One wallet state for the header and the landing page's calls to action, so
  // a loading state or an error shows in both.
  const wallet: WalletState = {
    isConnected,
    publicKey,
    account,
    onSignedIn: refreshSession,
    isLoading,
    error,
    onConnect: connectFreighter,
    choices: wallets?.map((name) => ({ name, select: () => { void connectWallet(name); } })),
    onVerify: verifyWallet,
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
  // Single owner of the draft (components, theme, pages, navigation), shared by IdentityEditor
  // (sidebar) and Canvas. Both must read and save the SAME copy: with separate
  // hook instances, a theme edit would persist stale components (deleting
  // blocks) and a canvas edit would persist a stale theme (reverting presets).
  const [autoSave, setAutoSave] = useAutoSavePreference();
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsedPreference();
  // The element at the end of the sidebar that the canvas renders its palette into.
  const [paletteSlot, setPaletteSlot] = useState<HTMLElement | null>(null);
  const [outlineSlot, setOutlineSlot] = useState<HTMLDivElement | null>(null);
  const [inspectorSlot, setInspectorSlot] = useState<HTMLDivElement | null>(null);
  // Wide layouts have room for a separate block inspector.
  const wide = useWideLayout();
  // The store being edited: ?store= in the URL, else the owner's first store. Every owner request below
  // names it, and all state is keyed by it, so nothing from one store shows in or saves to another.
  const selected = useSelectedStore(hydrated && isConnected ? ownerKey : null);
  const storeId = selected.storeId;
  // Nothing loads until the store is known, nor for a store this account does not have.
  const owner = hydrated && isConnected && selected.ready && !selected.notFound && !selected.loadFailed ? ownerKey : null;
  const layoutHook = useStoreLayout(owner, {
    autoSave,
    storeId,
    // A new wallet's first save made its first store: put it in the URL (and the switcher).
    onStoreCreated: (id) => { selected.select(id); void selected.refresh(); },
  });
  // Single owner of products state, shared by ProductManager (sidebar) and
  // every PRODUCT_GRID and PRODUCT_ROW block on the canvas and the product row's settings, so the preview stays in sync.
  const productsHook = useProducts(owner, false, storeId);
  const ordersHook = useOrders(owner, storeId);
  // Issues with something unread for the owner; the toolbar links to them only when there are some.
  const unreadIssues = useIssueCount(owner, storeId).unread;
  const contactCountHook = useContactSubmissionCount(owner, storeId);
  const newsletterCountHook = useNewsletterSubscriberCount(owner, storeId);
  const currentStore = selected.stores.find((s) => s.id === storeId) ?? null;
  // Links to the other owner pages keep the store the URL chose.
  const href = (path: string) => ownerHref(path, selected.requestedId);

  // The page being edited. A page that is gone (deleted, or missing after the
  // draft changed) falls back to Home, so nothing ever indexes a missing page.
  const [selectedPageId, setSelectedPageId] = useState(HOME_PAGE_ID);
  // A store change waiting on the Unsaved changes dialog.
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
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
  }, [ownerKey, storeId]);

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
  const canAddSamples = draftReady && !productsHook.isLoading && !productsHook.loadFailed && productsHook.products.length === 0;

  // True while sample products are being created, so a second Apply (or a
  // double click) cannot create them twice.
  const addingSamples = useRef(false);
  // The account signed in now, read by addSamples between awaits: samples for
  // one account must never land in another's store.
  const currentKey = useRef(ownerKey);
  currentKey.current = ownerKey;
  // The store on screen and the latest products hook, read between awaits: a new wallet's first save makes
  // its store mid-way (the URL then names it), and samples must follow it but never go to another store.
  const currentStoreId = useRef(storeId);
  currentStoreId.current = storeId;
  const latestProducts = useRef(productsHook);
  latestProducts.current = productsHook;

  // Creates the applied template's samples after the draft is saved, so a
  // failure never blocks the template. The server is asked first: the list on
  // screen may be stale, and samples must never mix with the owner's products.
  // Best effort: every sample is tried, nothing is rolled back, and the owner
  // is told plainly what happened.
  const addSamples = async (owner: string, samples: readonly SampleProduct[]) => {
    addingSamples.current = true;
    // The store the samples belong to; null until a new wallet's first save names it.
    let target = currentStoreId.current;
    const switchedStore = () => {
      const now = currentStoreId.current;
      if (target === null) { target = now; return false; }
      return now !== target;
    };
    try {
      let existing: unknown;
      try {
        // The owner's own reads. Without a known store, ask for the store list first: none means no products
        // to mix with, and a failed list is not an empty store.
        let id = target;
        if (id === null) {
          const res = await ownerFetch(owner, '/api/stores', { cache: 'no-store' });
          const list: unknown = await res.json();
          if (isAccountChanged(list)) { toast(ACCOUNT_CHANGED_MESSAGE); return; }
          if (!res.ok || !isStoreList(list)) throw new Error('The store list could not be read.');
          id = list.stores[0]?.id ?? null;
        }
        if (id === null) existing = [];
        else {
          const res = await ownerFetch(owner, `/api/store/products?storeId=${encodeURIComponent(id)}`);
          const data: unknown = await res.json();
          if (isAccountChanged(data)) { toast(ACCOUNT_CHANGED_MESSAGE); return; }
          existing = res.ok ? (data as { products?: unknown }).products : undefined;
        }
      } catch {
        existing = undefined;
      }
      if (currentKey.current !== owner) {
        toast('Sample products were not added because you switched accounts.');
        return;
      }
      if (switchedStore()) {
        toast('Sample products were not added because you switched stores.');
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
        const account = currentKey.current !== owner;
        if (account || switchedStore()) {
          const added = i - failed;
          const what = account ? 'accounts' : 'stores';
          toast(
            added === 0
              ? `Sample products were not added because you switched ${what}.`
              : `Added ${added} of ${samples.length} sample products before you switched ${what}. The rest were not added.`,
          );
          return;
        }
        try {
          await latestProducts.current.addProduct(samples[i]);
        } catch (error) {
          // Another tab signed in to another account: every further sample would be refused too.
          if (error instanceof Error && error.message === ACCOUNT_CHANGED_MESSAGE) { toast(ACCOUNT_CHANGED_MESSAGE); return; }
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
    if (options.withSamples && canAddSamples && options.samples.length > 0 && ownerKey) {
      if (addingSamples.current) toast('Sample products are still being added. Try again in a moment.');
      else void addSamples(ownerKey, options.samples);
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
      ownerKey={ownerKey ?? ''}
      handle={currentStore?.handle ?? null}
      flushDraft={layoutHook.flushSaves}
      canPublish={!layoutHook.isLoading && !layoutHook.loadError}
      previewSlug={activePage?.slug}
      hasUnsavedChanges={layoutHook.hasUnsavedChanges}
      accountChanged={layoutHook.accountChanged}
      storeId={storeId}
      createdStoreId={layoutHook.createdStoreId}
    />
  );

  // Leaving this store (switching, or opening Create store) never carries edits into another store.
  // Edits count as not saved while held back or after their save failed (saveError: the queued edit
  // no longer shows as unsaved, but the server's draft is behind). With auto-save on, saves finish (or
  // a failed one is re-sent) first, and a failure keeps the owner here. With auto-save off, the owner
  // chooses: save and switch, discard (the saved draft is put back and nothing is sent), or stay.
  const leaveStore = async (go: () => void) => {
    const notSaved = layoutHook.hasUnsavedChanges || layoutHook.saveError !== null;
    if (!autoSave && notSaved) {
      setPendingLeave(() => go);
      return;
    }
    if ((notSaved || layoutHook.isSaving) && !(await layoutHook.flushSaves())) {
      toast("Your changes couldn't be saved, so the store wasn't switched. Try again.");
      return;
    }
    go();
  };
  const openCreatedStore = (store: StoreSummary) => {
    selected.select(store.id);
    void selected.refresh();
  };
  // Hidden until the saved layout has loaded: saving a theme or pages before
  // then would persist the not-yet-loaded (empty) draft.
  const settingsReady = !layoutHook.isLoading && !layoutHook.loadError;
  const storeSettings = settingsReady && ownerKey !== null ? (
    <StoreSettingsDialog
      accountId={ownerKey}
      editingHeading={editingHeading}
      canSave={layoutHook.hasUnsavedChanges && !layoutHook.isSaving}
      onSave={() => { void layoutHook.flushSaves(); }}
      saveError={layoutHook.saveError}
      storeId={storeId}
      pages={<PageManager draft={draft} activePageId={activePageId} onSelect={setSelectedPageId} onChange={layoutHook.updateDraft} />}
      navigation={<NavigationEditor navigation={layoutHook.navigation} pages={layoutHook.pages} onChange={(navigation) => {
        const brand = layoutHook.navigation?.brand;
        const theme = layoutHook.theme;
        layoutHook.updateDraft({
          navigation,
          ...(!navigation && brand && theme.brandName === undefined ? { theme: { ...theme, brandName: brand } } : {}),
        });
      }} />}
      identity={<IdentityEditor
        accountId={ownerKey}
        theme={layoutHook.theme}
        legacyBrand={layoutHook.navigation?.brand}
        onChange={(theme) => layoutHook.updateDraft({ theme })}
        // Without a store list (it failed to load) the address field is left out rather than shown wrongly.
        store={currentStore ?? (storeId === null ? null : undefined)}
        onHandleRenamed={() => { void selected.refresh(); }}
      />}
      storefront={<StorefrontSettings theme={layoutHook.theme} pages={layoutHook.pages} onChange={(theme) => layoutHook.updateDraft({ theme })} />}
      dashboard={
        <>
          <DashboardSummary
            productCount={productsHook.loadFailed ? null : productsHook.products.length}
            contactSubmissionCount={contactCountHook.count}
            newsletterSubscriberCount={newsletterCountHook.count}
            isLoading={contactCountHook.isLoading || newsletterCountHook.isLoading || productsHook.isLoading}
          />
          <MerchantBilling key={`${ownerKey}|${storeId ?? ''}`} accountId={ownerKey} ownerWallet={publicKey ?? ''} storeId={storeId} />
        </>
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

  // Also while the owner's stores load: the store to edit is not known yet.
  if (!hydrated || (isConnected && !selected.ready)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 transition-colors duration-300">
        {header}
        <main id="main" ref={mainRef} tabIndex={-1} aria-busy="true" className="focus:outline-none" />
      </div>
    );
  }

  if (!isConnected || ownerKey === null) {
    return (
      <div className="min-h-screen bg-white dark:bg-slate-950 transition-colors duration-300">
        {header}
        <main id="main" ref={mainRef} tabIndex={-1} className="focus:outline-none">
          <AccountNotice signedIn={false} className="mx-4 mt-4 sm:mx-auto" />
          <LandingPage wallet={wallet} />
        </main>
        <footer className="border-t border-slate-200 px-4 py-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <p>SoroCart: a store builder on the Stellar network.</p>
          <PricingLink className="mt-2 inline-block underline underline-offset-2">Pricing</PricingLink>
          <LegalLinks className="mt-2" />
        </footer>
        <Toaster />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950">
      {header}
      <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto max-w-[112rem] px-3 py-3 focus:outline-none sm:px-5">
        <h1 className="sr-only">SoroCart builder</h1>
        <AccountNotice signedIn className="mb-3" />
        {selected.notFound ? (
          <StoreNotFound href="/" />
        ) : selected.loadFailed ? (
          <LoadFailed what="stores" message={selected.loadMessage} onRetry={selected.refresh} />
        ) : layoutHook.loadError ? (
          <Alert variant="destructive" className="mx-auto max-w-4xl text-center">
            <p className="mb-4">{layoutHook.accountChanged ? ACCOUNT_CHANGED_MESSAGE : "We couldn't load your store. Your saved draft hasn't been changed."}</p>
            <Button type="button" onClick={layoutHook.retryLoad}>Try again</Button>
          </Alert>
        ) : (
          <BuilderWorkspace
            wide={wide}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)}
            paletteRef={setPaletteSlot}
            outlineRef={setOutlineSlot}
            inspectorRef={setInspectorSlot}
            inspectorOpen={wide && selection !== null}
            toolbar={!layoutHook.isLoading && (
              <section aria-label="Builder controls" className="relative flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <PageSwitcher pages={layoutHook.pages} activePageId={activePageId} onSelect={setSelectedPageId} />
                <StoreSwitcher accountId={ownerKey} stores={selected.stores} storeId={storeId} limit={selected.limit} limitMessage={selected.limitMessage}
                  onSelect={(id) => { void leaveStore(() => selected.select(id)); }} onCreated={openCreatedStore}
                  onBeforeCreate={(open) => { void leaveStore(open); }} />
                <UnsavedChangesDialog open={pendingLeave !== null} saveError={layoutHook.saveError}
                  onSave={layoutHook.flushSaves} onCancel={() => setPendingLeave(null)}
                  onLeave={() => { const go = pendingLeave; setPendingLeave(null); go?.(); }}
                  onDiscard={() => { const go = pendingLeave; setPendingLeave(null); layoutHook.discard(); go?.(); }} />
                <StoreMenu>
                  <div role="group" aria-label="Store design" className="flex flex-col gap-1 [&>button]:justify-start">
                    {storeSettings}
                    {!storeIsEmpty && (
                      <StartingPoint ready={draftReady} isEmpty={false} onApply={applyTemplate} canAddSamples={canAddSamples} focusAfterApply={editingHeading} />
                    )}
                  </div>
                  <nav aria-label="Store operations" className="flex flex-col gap-1 border-t border-slate-200 pt-2 [&>a]:justify-start">
                    <Link href={href('/products')} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                      Products{!productsHook.isLoading && !productsHook.loadFailed ? ` (${productsHook.products.length})` : ''}
                    </Link>
                    <Link href={href('/orders')} title="Pending orders" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                      Orders{!ordersHook.isLoading && ordersHook.pendingCount > 0 ? ` (${ordersHook.pendingCount})` : ''}
                    </Link>
                    {unreadIssues > 0 && (
                      <Link href={href('/orders?filter=issues')} title="Issues with new messages" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                        {`Issues (${unreadIssues})`}
                      </Link>
                    )}
                    <Link href={href('/discounts')} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Discounts</Link>
                  </nav>
                </StoreMenu>
                <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                  <SaveControls
                    autoSave={autoSave}
                    onAutoSaveChange={setAutoSave}
                    hasUnsavedChanges={layoutHook.hasUnsavedChanges}
                    isSaving={layoutHook.isSaving}
                    onSave={() => { void layoutHook.flushSaves(); }}
                  />
                  {publishPanel}
                </div>
              </section>
            )}
          >
            <SaveErrorBanner message={layoutHook.saveError} onRetry={() => { void layoutHook.flushSaves(); }} />
            {productsHook.loadFailed && <LoadFailed what="products" message={productsHook.loadMessage} onRetry={productsHook.retryLoad} />}
            {storeIsEmpty && <StartingPoint ready={draftReady} isEmpty onApply={applyTemplate} canAddSamples={canAddSamples} focusAfterApply={editingHeading} />}
            <UploadsProvider accountId={ownerKey} storeId={storeId}><Canvas
              key={activePageId}
              publicKey={publicKey ?? ''}
              handle={currentStore?.handle ?? null}
              components={activeComponents}
              onChange={handleCanvasChange}
              theme={layoutHook.theme}
              pages={layoutHook.pages}
              isLoading={layoutHook.isLoading}
              products={productsHook.products}
              productsLoading={productsHook.isLoading}
              heading={`Editing: ${activePage?.title ?? 'Home'}`}
              headingRef={editingHeading}
              paletteSlot={paletteSlot}
              outlineSlot={outlineSlot}
              inspectorSlot={wide ? inspectorSlot : undefined}
              selectedId={selection}
              onSelect={setSelectedId}
            /></UploadsProvider>
          </BuilderWorkspace>
        )}
      </main>
      <Toaster />
    </div>
  );
}
