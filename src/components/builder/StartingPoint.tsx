'use client';

import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import { StoreDraft } from '@/types/store';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { ApplyOptions, TemplatePicker } from '@/components/builder/TemplatePicker';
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

// Offer the inline picker only before the owner has customized the draft.
export const isEmptyDraft = (draft: StoreDraft): boolean =>
  draft.components.length === 0 && draft.pages.length === 0 && !draft.navigation &&
  draft.theme.primaryColor === DEFAULT_THEME.primaryColor &&
  draft.theme.backgroundColor === DEFAULT_THEME.backgroundColor &&
  draft.theme.textColor === DEFAULT_THEME.textColor &&
  draft.theme.fontFamily === DEFAULT_THEME.fontFamily;

interface Props {
  // False while the owner's draft is loading or failed to load. Nothing shows
  // then: the empty draft on screen is not theirs, so offering to fill or
  // replace it could overwrite their real store.
  ready: boolean;
  isEmpty: boolean;
  // Receives the whole template draft; the caller saves it in one update. The
  // options say whether the owner asked for the template's sample products.
  onApply: (draft: StoreDraft, options: ApplyOptions) => void;
  // True when the store has no products yet; only then is the samples box offered.
  canAddSamples?: boolean;
  // Takes focus after a template is applied, since the control that applied it
  // (the picker's Apply, or the dialog) goes away.
  focusAfterApply?: React.RefObject<HTMLElement | null>;
}

// An empty store offers the templates outright. A store with content only gets
// a button, and replacing it asks first, so nothing is ever changed unasked.
export const StartingPoint = ({ ready, isEmpty, onApply, canAddSamples = false, focusAfterApply }: Props) => {
  const [open, setOpen] = useState(false);
  // Set when the dialog closes because a template was applied, so the dialog
  // does not hand focus back to its trigger.
  const appliedRef = useRef(false);

  const apply = (draft: StoreDraft, options: ApplyOptions) => {
    onApply(draft, options);
    focusAfterApply?.current?.focus();
    toast('Template applied');
  };

  if (!ready) return null;

  if (isEmpty) {
    return (
      <section aria-labelledby="starting-point-heading" className="mb-6">
        <h3 id="starting-point-heading" className="text-lg font-semibold text-slate-800 dark:text-white">
          Choose a starting point
        </h3>
        <p className="mt-1 mb-3 text-sm text-slate-600 dark:text-slate-400">
          Start from a ready-made store and replace the text and products with your own, or start blank.
        </p>
        <TemplatePicker onApply={apply} canAddSamples={canAddSamples} />
      </section>
    );
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (next) appliedRef.current = false;
        setOpen(next);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Start from template
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        className="max-h-[90vh] overflow-y-auto"
        onCloseAutoFocus={(e) => {
          if (!appliedRef.current) return;
          e.preventDefault();
          focusAfterApply?.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Replace your current store?</AlertDialogTitle>
          <AlertDialogDescription>
            The template replaces all your blocks, pages, navigation and theme. Your live pages only change when you publish.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <TemplatePicker
          className="border-0 shadow-none p-0 sm:p-0"
          applyLabel="Replace store"
          secondaryAction={<AlertDialogCancel className="mt-0">Cancel</AlertDialogCancel>}
          canAddSamples={canAddSamples}
          onApply={(draft, options) => {
            appliedRef.current = true;
            setOpen(false);
            apply(draft, options);
          }}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
};
