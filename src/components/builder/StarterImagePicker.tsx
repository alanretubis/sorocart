'use client';

import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { MEDIA_COLLECTION_LABELS, MediaTemplateId, SELECTABLE_STARTER_IMAGES } from '@/lib/starterMedia';

interface Props {
  currentAddress: string;
  onSelect: (path: string) => void;
}

// Callers key this component by block identity, so staged choices never travel
// between blocks. Closing unmounts every picker control and thumbnail.
export function StarterImagePicker({ currentAddress, onSelect }: Props) {
  const id = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | MediaTemplateId>('all');
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const visible = SELECTABLE_STARTER_IMAGES.filter((item) => filter === 'all' || item.collection === filter);
  const selected = visible.find((item) => item.path === pending && !failed.has(item.path));
  const close = () => {
    setOpen(false);
    setPending(null);
    opener.current?.focus();
  };
  const toggle = () => {
    if (open) { close(); return; }
    setFilter('all');
    setFailed(new Set());
    setPending(SELECTABLE_STARTER_IMAGES.some((item) => item.path === currentAddress) ? currentAddress : null);
    setOpen(true);
  };

  return (
    <div className="min-w-0 space-y-2">
      <Button ref={opener} type="button" variant="outline" className="h-auto whitespace-normal text-left" aria-expanded={open} aria-controls={`${id}-panel`} onClick={toggle}>
        Choose starter image
      </Button>
      {open && (
        <section data-starter-image-picker-open="" id={`${id}-panel`} aria-labelledby={`${id}-title`} className="min-w-0 space-y-3 rounded-lg border border-border bg-background p-2 text-foreground"
          onKeyDownCapture={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}>
          <h3 id={`${id}-title`} className="text-sm font-semibold">Starter images</h3>
          <div role="group" aria-label="Image collection" className="flex flex-wrap gap-1">
            {(['all', ...Object.keys(MEDIA_COLLECTION_LABELS)] as Array<'all' | MediaTemplateId>).map((value) => (
              <Button key={value} type="button" variant={filter === value ? 'default' : 'outline'} size="sm" aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  // A hidden choice must not become applicable when a filter changes.
                  if (!SELECTABLE_STARTER_IMAGES.some((item) => item.path === pending && (value === 'all' || item.collection === value))) setPending(null);
                }}>
                {value === 'all' ? 'All' : MEDIA_COLLECTION_LABELS[value]}
              </Button>
            ))}
          </div>
          <p role="status" className="text-xs text-muted-foreground">{visible.length} images</p>
          <fieldset className="min-w-0">
            <legend className="mb-2 text-xs font-medium">Choose an image</legend>
            <div className="grid max-h-80 min-w-0 grid-cols-2 gap-2 overflow-y-auto p-1">
              {visible.map((item) => (
                <Card key={item.id} className="min-w-0 overflow-hidden p-2 focus-within:ring-2 focus-within:ring-ring">
                  <Label htmlFor={`${id}-${item.id}`} className="block cursor-pointer space-y-2 text-xs leading-normal">
                    <span className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded bg-muted">
                      {failed.has(item.path) ? <span id={`${id}-${item.id}-error`} className="p-1 text-foreground">Image unavailable</span> : (
                        <img src={item.path} alt="" loading="lazy" width={160} height={120} className="h-full w-full object-contain"
                          onError={() => setFailed((previous) => new Set(previous).add(item.path))} />
                      )}
                    </span>
                    <span className="flex items-start gap-1">
                      <input id={`${id}-${item.id}`} name={`${id}-image`} type="radio" aria-label={item.label} aria-describedby={failed.has(item.path) ? `${id}-${item.id}-error` : undefined} value={item.path} checked={pending === item.path && !failed.has(item.path)}
                        disabled={failed.has(item.path)} onChange={() => setPending(item.path)} className="mt-0.5 shrink-0 accent-primary" />
                      <span className="min-w-0 break-words">{item.label}</span>
                    </span>
                  </Label>
                </Card>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!selected} onClick={() => {
              if (!selected) return;
              onSelect(selected.path);
              close();
            }}>Use image</Button>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          </div>
        </section>
      )}
    </div>
  );
}
