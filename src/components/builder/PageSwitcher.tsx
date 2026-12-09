'use client';

import React from 'react';
import { HOME_PAGE_ID } from '@/lib/storeContent';
import { StorePage } from '@/types/store';

interface Props {
  pages: StorePage[];
  activePageId: string;
  onSelect: (id: string) => void;
}

export function PageSwitcher({ pages, activePageId, onSelect }: Props) {
  return (
    <select aria-label="Editing page" value={activePageId} onChange={(event) => onSelect(event.currentTarget.value)}
      className="h-9 min-w-0 max-w-32 rounded-md border border-input bg-white px-2 text-sm font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-48">
      <option value={HOME_PAGE_ID}>Home</option>
      {pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}
    </select>
  );
}
