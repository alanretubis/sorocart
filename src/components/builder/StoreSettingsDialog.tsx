'use client';

import React, { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { StoreGoogleSignIn } from './StoreGoogleSignIn';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Props {
  // The account the store belongs to.
  accountId: string;
  pages: React.ReactNode;
  navigation: React.ReactNode;
  identity: React.ReactNode;
  storefront: React.ReactNode;
  dashboard: React.ReactNode;
  editingHeading: React.RefObject<HTMLElement | null>;
  canSave: boolean;
  onSave: () => void;
  saveError: string | null;
  // The store being edited (null: the owner's first store), for the settings saved outside the draft.
  storeId?: string | null;
}

// Pages, navigation, identity and the dashboard summary. They edit the builder's own draft, so
// they open over it (not on another page) and unsaved changes stay in the same session.
export function StoreSettingsDialog({ accountId, pages, navigation, identity, storefront, dashboard, editingHeading, canSave, onSave, saveError, storeId = null }: Props) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('pages');
  const returnFocus = useRef<HTMLElement | null>(null);

  const launch = (event: React.MouseEvent<HTMLButtonElement>, tab: 'pages' | 'navigation' | 'identity') => {
    returnFocus.current = event.currentTarget;
    setActiveTab(tab);
    setOpen(true);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={(event) => launch(event, 'pages')}>Manage pages</Button>
      <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={(event) => launch(event, 'navigation')}>Store navigation</Button>
      <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={(event) => launch(event, 'identity')}>Store settings</Button>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          if (!returnFocus.current?.isConnected) return;
          event.preventDefault();
          returnFocus.current.focus();
        }}>
        <DialogHeader>
          <DialogTitle>Store settings</DialogTitle>
          <DialogDescription>{activeTab === 'sign-in' ? 'Manage how shoppers sign in to this store.' : 'Changes apply to your draft and go live when you publish.'}</DialogDescription>
        </DialogHeader>
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="pages">Pages</TabsTrigger>
            <TabsTrigger value="navigation">Navigation</TabsTrigger>
            <TabsTrigger value="identity">Identity</TabsTrigger>
            <TabsTrigger value="storefront">Storefront</TabsTrigger>
            <TabsTrigger value="sign-in">Sign-in</TabsTrigger>
            <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
          </TabsList>
          <TabsContent value="pages">
            {pages}
            <Button type="button" variant="outline" className="mt-3" onClick={() => {
              returnFocus.current = editingHeading.current;
              setOpen(false);
            }}>Edit selected page</Button>
          </TabsContent>
          <TabsContent value="navigation">{navigation}</TabsContent>
          <TabsContent value="identity">{identity}</TabsContent>
          <TabsContent value="storefront">{storefront}</TabsContent>
          <TabsContent value="sign-in"><StoreGoogleSignIn key={storeId ?? ''} accountId={accountId} storeId={storeId} /></TabsContent>
          <TabsContent value="dashboard">{dashboard}</TabsContent>
        </Tabs>
        {activeTab !== 'sign-in' && saveError && <Alert variant="destructive">{saveError}</Alert>}
        {activeTab !== 'sign-in' && <div className="flex justify-end border-t pt-3">
          <Button type="button" disabled={!canSave} onClick={onSave}>Save changes</Button>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
