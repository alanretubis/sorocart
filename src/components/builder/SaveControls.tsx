'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface Props {
  autoSave: boolean;
  onAutoSaveChange: (value: boolean) => void;
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  onSave: () => void;
}

export const SaveControls = ({ autoSave, onAutoSaveChange, hasUnsavedChanges, isSaving, onSave }: Props) => {
  const status = isSaving
    ? 'Saving...'
    : hasUnsavedChanges
      ? 'Unsaved changes. Preview shows the last saved draft.'
      : 'All changes saved';

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-2 dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-center gap-2">
        <Switch id="auto-save" checked={autoSave} onCheckedChange={onAutoSaveChange} />
        <Label htmlFor="auto-save" className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Auto-save
        </Label>
      </div>
      <p role="status" aria-live="polite" className="min-w-0 flex-1 text-sm text-slate-600 dark:text-slate-400">
        {status}
      </p>
      {!autoSave && (
        <Button type="button" size="sm" onClick={onSave} disabled={!hasUnsavedChanges || isSaving}>
          Save changes
        </Button>
      )}
    </div>
  );
};
