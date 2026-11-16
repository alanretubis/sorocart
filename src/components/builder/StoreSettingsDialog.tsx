'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Props {
  pages: React.ReactNode;
  navigation: React.ReactNode;
  theme: React.ReactNode;
  dashboard: React.ReactNode;
}

// Pages, navigation, theme and the dashboard summary. They edit the builder's own draft, so
// they open over it (not on another page) and unsaved changes stay in the same session.
export const StoreSettingsDialog = ({ pages, navigation, theme, dashboard }: Props) => (
  <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" size="sm">Store settings</Button>
    </DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
      <DialogHeader>
        <DialogTitle>Store settings</DialogTitle>
        <DialogDescription>Changes apply to your draft and go live when you publish.</DialogDescription>
      </DialogHeader>
      <Tabs defaultValue="pages">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="pages">Pages</TabsTrigger>
          <TabsTrigger value="navigation">Navigation</TabsTrigger>
          <TabsTrigger value="theme">Theme</TabsTrigger>
          <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
        </TabsList>
        <TabsContent value="pages">{pages}</TabsContent>
        <TabsContent value="navigation">{navigation}</TabsContent>
        <TabsContent value="theme">{theme}</TabsContent>
        <TabsContent value="dashboard">{dashboard}</TabsContent>
      </Tabs>
    </DialogContent>
  </Dialog>
);
