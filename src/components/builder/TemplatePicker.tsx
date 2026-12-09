'use client';

import React, { useId, useRef, useState } from 'react';
import { FilePlus } from 'lucide-react';
import { StoreDraft } from '@/types/store';
import { DEFAULT_TEMPLATE_ID, STORE_TEMPLATES, SampleProduct, StoreTemplate, TemplateCategory } from '@/lib/templates';
import { newDraftId } from '@/lib/storeContent';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Filter = TemplateCategory | 'all';

// Every chip shows even while its category has no templates yet.
const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'general', label: 'General' },
  { id: 'fashion', label: 'Fashion' },
  { id: 'beauty', label: 'Beauty' },
  { id: 'sports', label: 'Sports' },
];

// The bundled thumbnails are drawn at this size; the attributes reserve the
// space before the picture loads, so the cards never jump.
const THUMB_WIDTH = 400;
const THUMB_HEIGHT = 260;

const inFilter = (filter: Filter) => (t: StoreTemplate) => filter === 'all' || t.category === filter;

const countText = (n: number) => (n === 0 ? 'No templates here yet.' : `${n} ${n === 1 ? 'template' : 'templates'}`);

// Whether the owner asked for sample products, and the applied template's own
// samples, so the caller creates exactly the ones this template defines.
export type ApplyOptions = { withSamples: boolean; samples: readonly SampleProduct[] };

interface Props {
  // Receives a fresh draft of the chosen template and the sample options.
  onApply: (draft: StoreDraft, options: ApplyOptions) => void;
  // True only when the store has no products, so samples can never duplicate
  // or mix with the owner's own.
  canAddSamples?: boolean;
  disabled?: boolean;
  // The apply button's text; the replace dialog says what it will do.
  applyLabel?: string;
  // Rendered before the apply button, such as a dialog's Cancel.
  secondaryAction?: React.ReactNode;
  className?: string;
}

// Template cards filtered by category chips. The cards hold native radio
// inputs, so arrow keys move between the visible ones. Applying builds a fresh
// draft with new ids.
export const TemplatePicker = ({
  onApply,
  canAddSamples = false,
  disabled = false,
  applyLabel = 'Apply',
  secondaryAction,
  className,
}: Props) => {
  const uid = useId();
  const [filter, setFilter] = useState<Filter>('all');
  const [chosen, setChosen] = useState<StoreTemplate['id']>(DEFAULT_TEMPLATE_ID);
  const [samplesTicked, setSamplesTicked] = useState(true);
  const radios = useRef(new Map<string, HTMLInputElement>());

  const visible = STORE_TEMPLATES.filter(inFilter(filter));
  // Apply only ever acts on a card the owner can see.
  const template = visible.find((t) => t.id === chosen) ?? visible[0];
  const offersSamples = canAddSamples && template !== undefined && template.sampleProducts.length > 0;
  // The box starts ticked for every template: choosing another one ticks it
  // again (state adjusted during render, so no unticked frame shows).
  const [tickedFor, setTickedFor] = useState(template?.id);
  if (tickedFor !== template?.id) {
    setTickedFor(template?.id);
    setSamplesTicked(true);
  }
  const groupLabelId = `${uid}-filter-label`;

  const choose = (next: Filter) => {
    setFilter(next);
    // A choice the chip hides moves to the first card left; an empty chip
    // keeps it, so coming back finds it again.
    const shown = STORE_TEMPLATES.filter(inFilter(next));
    if (shown.length > 0 && !shown.some((t) => t.id === chosen)) setChosen(shown[0].id);
  };

  return (
    <Card className={cn('p-4 sm:p-6 flex flex-col gap-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span id={groupLabelId} className="sr-only">
          Template category
        </span>
        <div role="group" aria-labelledby={groupLabelId} className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const pressed = f.id === filter;
            return (
              <Button
                key={f.id}
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={pressed}
                disabled={disabled}
                onClick={() => choose(f.id)}
                className={cn(
                  'rounded-full',
                  // The pressed chip keeps its colour on hover: a lighter blue
                  // would drop the white text below 4.5:1.
                  pressed ? 'bg-primary text-primary-foreground border-primary hover:bg-primary hover:text-primary-foreground' : 'text-slate-700',
                )}
              >
                {f.label}
              </Button>
            );
          })}
        </div>
        <p role="status" className="text-sm text-slate-600">
          {countText(visible.length)}
        </p>
      </div>

      {visible.length > 0 && (
        <fieldset className="grid grid-cols-[repeat(auto-fill,minmax(min(14rem,100%),1fr))] gap-3">
          <legend className="sr-only">Starting template</legend>
          {visible.map((t) => {
            const inputId = `${uid}-${t.id}`;
            const descriptionId = `${inputId}-description`;
            const checked = t.id === template?.id;
            return (
              <div
                key={t.id}
                data-template-card
                // The whole card picks its template with a pointer; the
                // keyboard uses the radio inside.
                onClick={() => {
                  if (disabled) return;
                  setChosen(t.id);
                  radios.current.get(t.id)?.focus();
                }}
                className={cn(
                  'flex flex-col overflow-hidden rounded-lg border bg-white transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2',
                  checked ? 'border-primary ring-1 ring-primary' : 'border-slate-200 hover:border-slate-300',
                  disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                )}
              >
                {t.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={t.thumbnail}
                    alt=""
                    width={THUMB_WIDTH}
                    height={THUMB_HEIGHT}
                    loading="lazy"
                    className="aspect-[20/13] w-full border-b border-slate-200 bg-slate-100 object-cover"
                  />
                ) : (
                  // Same height as a picture, so cards in a row line up.
                  <div aria-hidden="true" className="flex aspect-[20/13] w-full items-center justify-center border-b border-dashed border-slate-300 bg-slate-50">
                    <FilePlus className="h-10 w-10 text-slate-400" strokeWidth={1.5} />
                  </div>
                )}
                <div className="flex items-start gap-3 p-3">
                  <input
                    ref={(el) => {
                      if (el) radios.current.set(t.id, el);
                      else radios.current.delete(t.id);
                    }}
                    type="radio"
                    id={inputId}
                    name={`${uid}-template`}
                    value={t.id}
                    checked={checked}
                    disabled={disabled}
                    aria-describedby={descriptionId}
                    onChange={() => setChosen(t.id)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer focus:outline-none disabled:cursor-not-allowed"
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
              </div>
            );
          })}
        </fieldset>
      )}

      {offersSamples && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id={`${uid}-samples`}
              checked={samplesTicked}
              disabled={disabled}
              aria-describedby={`${uid}-samples-hint`}
              onChange={(e) => setSamplesTicked(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed"
            />
            <Label htmlFor={`${uid}-samples`} className="text-sm text-slate-800 cursor-pointer">
              Add sample products
            </Label>
          </div>
          {/* Unlike the pages, products are live at once: the owner is told before applying. */}
          <p id={`${uid}-samples-hint`} className="pl-6 text-xs text-slate-600">
            Sample products are added to your store straight away and show on a published store. Remove them any time in Manage Products.
          </p>
        </div>
      )}

      <div className={cn('flex flex-wrap items-center justify-between gap-2', secondaryAction && 'sticky bottom-0 z-10 border-t bg-card py-2')}>
        {template && <p className="text-sm text-slate-700">Selected template <strong>{template.name}</strong></p>}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {secondaryAction}
          <Button
            type="button"
            disabled={disabled || !template}
            onClick={() => {
              if (!template) return;
              onApply(template.build(newDraftId), { withSamples: offersSamples && samplesTicked, samples: template.sampleProducts });
            }}
          >
            {applyLabel}
          </Button>
        </div>
      </div>
    </Card>
  );
};
