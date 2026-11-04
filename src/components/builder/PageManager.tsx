'use client';

import React, { useState } from 'react';
import { StoreDraft } from '@/types/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { SortableList } from '@/components/builder/SortableList';
import { HOME_PAGE_ID, MAX_PAGES, MAX_TITLE, removePage, slugify } from '@/lib/storeContent';

interface Props {
  draft: StoreDraft;
  activePageId: string;
  onSelect: (id: string) => void;
  onChange: (patch: Partial<StoreDraft>) => void;
}

const tabClass = (active: boolean) =>
  active ? 'bg-primary text-primary-foreground border-primary hover:bg-primary/90 hover:text-primary-foreground' : 'text-slate-700';

export const PageManager = ({ draft, activePageId, onSelect, onChange }: Props) => {
  const [newTitle, setNewTitle] = useState('');
  const activePage = draft.pages.find((p) => p.id === activePageId);
  // Renaming edits a local copy so an emptied field can show a message and
  // revert, while only non-empty titles reach the draft. Keyed by page so the
  // copy resets when the selection changes.
  const [renameState, setRenameState] = useState<{ id: string; value: string } | null>(null);
  const renameValue = activePage ? (renameState?.id === activePage.id ? renameState.value : activePage.title) : '';
  const renameEmpty = renameValue.trim() === '';
  const atLimit = draft.pages.length >= MAX_PAGES;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || atLimit) return;
    const id = crypto.randomUUID();
    const slug = slugify(title, draft.pages.map((p) => p.slug));
    onChange({ pages: [...draft.pages, { id, title, slug, components: [] }] });
    onSelect(id);
    setNewTitle('');
  };

  const handleRename = (value: string) => {
    if (!activePage) return;
    setRenameState({ id: activePage.id, value });
    if (value.trim() === '') return;
    onChange({ pages: draft.pages.map((p) => (p.id === activePage.id ? { ...p, title: value } : p)) });
  };

  const handleRenameBlur = () => {
    if (!activePage) return;
    if (renameEmpty) {
      setRenameState(null);
    } else if (renameValue !== renameValue.trim()) {
      setRenameState(null);
      onChange({ pages: draft.pages.map((p) => (p.id === activePage.id ? { ...p, title: renameValue.trim() } : p)) });
    }
  };

  const handleDelete = () => {
    if (!activePage) return;
    const next = removePage(draft, activePage.id);
    onChange({ components: next.components, pages: next.pages, navigation: next.navigation });
    onSelect(HOME_PAGE_ID);
  };

  return (
    <Card className="p-6 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Pages</h3>
      <div className="flex flex-wrap gap-2 mb-4">
        <Button
          type="button"
          variant="outline"
          aria-pressed={activePageId === HOME_PAGE_ID}
          className={tabClass(activePageId === HOME_PAGE_ID)}
          onClick={() => { onSelect(HOME_PAGE_ID); }}
        >
          Home
        </Button>
        {/* Home is always first and fixed; only the extra pages reorder. The
            list's own box is dissolved so its chips wrap in this row. */}
        <SortableList
          items={draft.pages}
          onReorder={(pages) => onChange({ pages })}
          label={(p) => p.title}
          strategy="rect"
          className="contents"
          itemClassName="flex items-center"
          renderItem={(p, handle) => (
            <>
              {handle}
              <Button
                type="button"
                variant="outline"
                aria-pressed={activePageId === p.id}
                className={tabClass(activePageId === p.id)}
                onClick={() => { onSelect(p.id); }}
              >
                {p.title}
              </Button>
            </>
          )}
        />
      </div>

      {activePage && (
        <div className="mb-4 flex flex-col gap-2">
          <Label className="text-xs font-medium text-slate-600" htmlFor="page-title">Page title</Label>
          <Input
            id="page-title"
            type="text"
            value={renameValue}
            maxLength={MAX_TITLE}
            onChange={(e) => handleRename(e.target.value)}
            onBlur={handleRenameBlur}
          />
          {renameEmpty && <p className="text-xs text-red-500">A page needs a title.</p>}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" className="self-start text-red-600 border-red-200 hover:bg-red-50 hover:text-red-600">
                Delete page
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete &quot;{activePage.title}&quot;?</AlertDialogTitle>
                <AlertDialogDescription>Its blocks and any links to it are removed.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={handleDelete}>
                  Confirm delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      <form onSubmit={handleAdd} className="flex flex-col gap-2">
        <Label className="text-xs font-medium text-slate-600" htmlFor="new-page-title">New page title</Label>
        <Input
          id="new-page-title"
          type="text"
          value={newTitle}
          maxLength={MAX_TITLE}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <Button type="submit" disabled={atLimit || newTitle.trim() === ''}>
          Add page
        </Button>
        {atLimit && <p className="text-xs text-slate-500">This store has reached the limit of {MAX_PAGES} pages.</p>}
      </form>
    </Card>
  );
};
