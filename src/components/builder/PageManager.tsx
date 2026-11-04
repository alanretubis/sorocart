'use client';

import React, { useState } from 'react';
import { StoreDraft } from '@/types/store';
import { HOME_PAGE_ID, MAX_PAGES, MAX_TITLE, removePage, slugify } from '@/lib/storeContent';

interface Props {
  draft: StoreDraft;
  activePageId: string;
  onSelect: (id: string) => void;
  onChange: (patch: Partial<StoreDraft>) => void;
}

const tabClass = (active: boolean) =>
  `px-3 py-1.5 text-sm rounded-lg border transition ${
    active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
  }`;

export const PageManager = ({ draft, activePageId, onSelect, onChange }: Props) => {
  const [newTitle, setNewTitle] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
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
    setConfirmingDelete(false);
    onChange({ components: next.components, pages: next.pages, navigation: next.navigation });
    onSelect(HOME_PAGE_ID);
  };

  return (
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Pages</h3>
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          aria-pressed={activePageId === HOME_PAGE_ID}
          className={tabClass(activePageId === HOME_PAGE_ID)}
          onClick={() => { setConfirmingDelete(false); onSelect(HOME_PAGE_ID); }}
        >
          Home
        </button>
        {draft.pages.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={activePageId === p.id}
            className={tabClass(activePageId === p.id)}
            onClick={() => { setConfirmingDelete(false); onSelect(p.id); }}
          >
            {p.title}
          </button>
        ))}
      </div>

      {activePage && (
        <div className="mb-4 flex flex-col gap-2">
          <label className="text-xs font-medium text-slate-600" htmlFor="page-title">Page title</label>
          <input
            id="page-title"
            type="text"
            value={renameValue}
            maxLength={MAX_TITLE}
            onChange={(e) => handleRename(e.target.value)}
            onBlur={handleRenameBlur}
            className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
          />
          {renameEmpty && <p className="text-xs text-red-500">A page needs a title.</p>}
          {confirmingDelete ? (
            <div className="flex flex-col gap-2" role="alertdialog" aria-label="Confirm delete">
              <p className="text-xs text-slate-700">
                Delete &quot;{activePage.title}&quot;? Its blocks and any links to it are removed.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={handleDelete} className="px-3 py-1.5 text-sm text-white bg-red-600 rounded-lg hover:bg-red-700">
                  Confirm delete
                </button>
                <button type="button" onClick={() => setConfirmingDelete(false)} className="px-3 py-1.5 text-sm text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmingDelete(true)} className="self-start px-3 py-1.5 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50">
              Delete page
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleAdd} className="flex flex-col gap-2">
        <label className="text-xs font-medium text-slate-600" htmlFor="new-page-title">New page title</label>
        <input
          id="new-page-title"
          type="text"
          value={newTitle}
          maxLength={MAX_TITLE}
          onChange={(e) => setNewTitle(e.target.value)}
          className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
        />
        <button
          type="submit"
          disabled={atLimit || newTitle.trim() === ''}
          className="py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition disabled:bg-blue-400"
        >
          Add page
        </button>
        {atLimit && <p className="text-xs text-slate-500">This store has reached the limit of {MAX_PAGES} pages.</p>}
      </form>
    </div>
  );
};
