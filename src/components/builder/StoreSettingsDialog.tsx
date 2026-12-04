'use client';

import React, { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Props {
  pages: React.ReactNode;
  navigation: React.ReactNode;
  theme: React.ReactNode;
  dashboard: React.ReactNode;
  editingHeading: React.RefObject<HTMLElement>;
  canSave: boolean;
  onSave: () => void;
  saveError: string | null;
}

// Pages, navigation, theme and the dashboard summary. They edit the builder's own draft, so
// they open over it (not on another page) and unsaved changes stay in the same session.
export function StoreSettingsDialog({ pages, navigation, theme, dashboard, editingHeading, canSave, onSave, saveError }: Props) {
  const [open, setOpen] = useState(false);
  const [initialTab, setInitialTab] = useState('pages');
  const returnFocus = useRef<HTMLElement | null>(null);

  const launch = (event: React.MouseEvent<HTMLButtonElement>, tab: 'pages' | 'navigation' | 'theme') => {
    returnFocus.current = event.currentTarget;
    setInitialTab(tab);
    setOpen(true);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={(event) => launch(event, 'pages')}>Manage pages</Button>
      <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={(event) => launch(event, 'navigation')}>Store navigation</Button>
      <Button type="button" variant="outline" size="sm" aria-haspopup="dialog" onClick={(event) => launch(event, 'theme')}>Store settings</Button>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          if (!returnFocus.current?.isConnected) return;
          event.preventDefault();
          returnFocus.current.focus();
        }}>
        <DialogHeader>
          <DialogTitle>Store settings</DialogTitle>
          <DialogDescription>Changes apply to your draft and go live when you publish.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue={initialTab}>
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="pages">Pages</TabsTrigger>
            <TabsTrigger value="navigation">Navigation</TabsTrigger>
            <TabsTrigger value="theme">Theme</TabsTrigger>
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
          <TabsContent value="theme">{theme}</TabsContent>
          <TabsContent value="dashboard">{dashboard}</TabsContent>
        </Tabs>
        {saveError && <Alert variant="destructive">{saveError}</Alert>}
        <div className="flex justify-end border-t pt-3">
          <Button type="button" disabled={!canSave} onClick={onSave}>Save changes</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
