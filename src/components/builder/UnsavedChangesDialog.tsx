'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const SAVE_FAILED = "Your changes couldn't be saved, so you're still on this store. Try again, or discard them.";

interface Props {
  open: boolean;
  // Saves the draft; resolves false when the save failed.
  onSave: () => Promise<boolean>;
  // The save message to show when a save failed, if the save gave one.
  saveError?: string | null;
  // Leaves the store after a save.
  onLeave: () => void;
  // Drops the edits, then leaves the store.
  onDiscard: () => void;
  onCancel: () => void;
}

// Asked before another store opens while auto-save is off and the draft has edits that are not saved:
// save them, drop them, or stay.
export function UnsavedChangesDialog({ open, onSave, saveError, onLeave, onDiscard, onCancel }: Props) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => { setFailed(false); onCancel(); };
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      if (await onSave()) { onLeave(); return; }
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next && !saving) close(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unsaved changes</AlertDialogTitle>
          <AlertDialogDescription>
            This store has changes that are not saved. Save them before you switch, or discard them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed && <Alert variant="destructive">{saveError || SAVE_FAILED}</Alert>}
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <AlertDialogCancel disabled={saving} className="mt-0">Cancel</AlertDialogCancel>
          <Button type="button" variant="outline" disabled={saving} onClick={() => { setFailed(false); onDiscard(); }}>
            Discard changes
          </Button>
          <Button type="button" disabled={saving} onClick={() => { void save(); }}>
            {saving ? 'Saving…' : 'Save and switch'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
