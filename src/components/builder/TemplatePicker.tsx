'use client';

import React, { useId, useState } from 'react';
import { StoreDraft } from '@/types/store';
import { DEFAULT_TEMPLATE_ID, STORE_TEMPLATES, StoreTemplate } from '@/lib/templates';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  onApply: (draft: StoreDraft) => void;
  disabled?: boolean;
  // The apply button's text; the replace dialog says what it will do.
  applyLabel?: string;
  // Rendered before the apply button, such as a dialog's Cancel.
  secondaryAction?: React.ReactNode;
  className?: string;
}

// One choice of starting template, from native radio inputs so arrow keys move
// between options. Applying builds a fresh draft with new ids.
export const TemplatePicker = ({ onApply, disabled = false, applyLabel = 'Apply', secondaryAction, className }: Props) => {
  const uid = useId();
  const [chosen, setChosen] = useState<StoreTemplate['id']>(DEFAULT_TEMPLATE_ID);
  const template = STORE_TEMPLATES.find((t) => t.id === chosen) ?? STORE_TEMPLATES[0];

  return (
    <Card className={cn('p-4 sm:p-6 flex flex-col gap-4', className)}>
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Starting template</legend>
        {STORE_TEMPLATES.map((t) => {
          const inputId = `${uid}-${t.id}`;
          const descriptionId = `${inputId}-description`;
          const checked = t.id === chosen;
          return (
            <div
              key={t.id}
              className={cn(
                'flex items-start gap-3 rounded-lg border p-3 sm:p-4 transition-colors',
                checked ? 'border-primary bg-primary/5' : 'border-slate-200',
              )}
            >
              <input
                type="radio"
                id={inputId}
                name={`${uid}-template`}
                value={t.id}
                checked={checked}
                disabled={disabled}
                aria-describedby={descriptionId}
                onChange={() => setChosen(t.id)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed"
              />
              <div className="min-w-0">
                <Label htmlFor={inputId} className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
                  {t.name}
                  {t.id === DEFAULT_TEMPLATE_ID && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Recommended</span>
                  )}
                </Label>
                <p id={descriptionId} className="mt-1 text-sm text-slate-600">
                  {t.description}
                </p>
              </div>
            </div>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        {secondaryAction}
        <Button type="button" disabled={disabled} onClick={() => onApply(template.build(() => crypto.randomUUID()))}>
          {applyLabel}
        </Button>
      </div>
    </Card>
  );
};
