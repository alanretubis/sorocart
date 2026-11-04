'use client';

import React, { useState } from 'react';
import { StoreDraft } from '@/types/store';
import { TemplatePicker } from '@/components/builder/TemplatePicker';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

// Empty means nothing the owner could lose: no Home blocks and no extra pages.
export const isEmptyDraft = (draft: StoreDraft): boolean =>
  draft.components.length === 0 && draft.pages.length === 0;

interface Props {
  isEmpty: boolean;
  // Receives the whole template draft; the caller saves it in one update.
  onApply: (draft: StoreDraft) => void;
}

// An empty store offers the templates outright. A store with content only gets
// a button, and replacing it asks first, so nothing is ever changed unasked.
export const StartingPoint = ({ isEmpty, onApply }: Props) => {
  const [open, setOpen] = useState(false);

  if (isEmpty) {
    return (
      <section aria-labelledby="starting-point-heading" className="mb-6">
        <h3 id="starting-point-heading" className="text-lg font-semibold text-slate-800 dark:text-white">
          Choose a starting point
        </h3>
        <p className="mt-1 mb-3 text-sm text-slate-600 dark:text-slate-400">
          Start from a ready-made store and replace the text and products with your own, or start blank.
        </p>
        <TemplatePicker onApply={onApply} />
      </section>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Start from template
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Replace your current store?</AlertDialogTitle>
          <AlertDialogDescription>
            The template replaces all your blocks, pages, navigation and theme. Your live site only changes when you publish.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <TemplatePicker
          className="border-0 shadow-none p-0 sm:p-0"
          applyLabel="Replace store"
          secondaryAction={<AlertDialogCancel className="mt-0">Cancel</AlertDialogCancel>}
          onApply={(draft) => {
            setOpen(false);
            onApply(draft);
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
};
