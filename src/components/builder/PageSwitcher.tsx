'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { HOME_PAGE_ID } from '@/lib/storeContent';
import { StorePage } from '@/types/store';

interface Props {
  pages: StorePage[];
  activePageId: string;
  onSelect: (id: string) => void;
}

const chip = (active: boolean) =>
  active ? 'bg-primary text-primary-foreground border-primary hover:bg-primary/90 hover:text-primary-foreground' : 'text-slate-700';

// Quick switching between Home and the extra pages. Adding, renaming, deleting
// and reordering pages are in Store settings. Nothing shows until there is a second page.
export const PageSwitcher = ({ pages, activePageId, onSelect }: Props) => {
  if (pages.length === 0) return null;
  return (
    <nav aria-label="Pages being edited" className="mb-3 flex flex-wrap gap-2">
      {[{ id: HOME_PAGE_ID, title: 'Home' }, ...pages].map((p) => (
        <Button key={p.id} type="button" size="sm" variant="outline" aria-pressed={activePageId === p.id} className={chip(activePageId === p.id)} onClick={() => onSelect(p.id)}>
          {p.title}
        </Button>
      ))}
    </nav>
  );
};
