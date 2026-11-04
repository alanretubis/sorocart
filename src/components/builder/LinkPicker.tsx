'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { LinkTarget, StorePage } from '@/types/store';
import { HOME_PAGE_ID, safeHref } from '@/lib/storeContent';

interface Props {
  value: LinkTarget | null;
  pages: StorePage[];
  onChange: (target: LinkTarget | null) => void;
  // False for links that must always point somewhere, which hides "No link".
  allowNone?: boolean;
  // Name of the page a link keeps pointing to while Outside address has no
  // usable address; shown as an explanation when that is the case.
  fallbackName?: string;
}

const fieldClass = 'w-full p-2 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg';
const labelClass = 'text-xs font-medium text-slate-500 block mb-1';

const modeOf = (value: LinkTarget | null): string =>
  value === null ? 'none' : value.kind === 'page' ? `page:${value.pageId}` : 'url';

export const LinkPicker = ({ value, pages, onChange, allowNone = true, fallbackName }: Props) => {
  const uid = useId();
  const [mode, setMode] = useState(modeOf(value));
  // What the owner has typed, which may not be a safe address (and so is never
  // passed on) while the stored value stays whatever was last valid.
  const [text, setText] = useState(value?.kind === 'url' ? value.href : '');
  // The last value this picker reported, so a different incoming value can be
  // told apart from the echo of its own change and resync the local state.
  const emitted = useRef<string>(JSON.stringify(value));
  const emit = (target: LinkTarget | null) => {
    emitted.current = JSON.stringify(target);
    onChange(target);
  };
  useEffect(() => {
    if (JSON.stringify(value) === emitted.current) return;
    emitted.current = JSON.stringify(value);
    setMode(modeOf(value));
    setText(value?.kind === 'url' ? value.href : '');
  }, [value]);
  const unavailableId =
    value?.kind === 'page' && value.pageId !== HOME_PAGE_ID && !pages.some((p) => p.id === value.pageId)
      ? value.pageId
      : null;
  const rejected = mode === 'url' && text.trim() !== '' && safeHref(text) === null;

  const handleMode = (next: string) => {
    setMode(next);
    if (next === 'none') emit(null);
    else if (next === 'url') {
      const href = safeHref(text);
      emit(href ? { kind: 'url', href } : null);
    } else emit({ kind: 'page', pageId: next.slice('page:'.length) });
  };

  const handleText = (next: string) => {
    setText(next);
    const href = safeHref(next);
    // An address that is rejected clears the link rather than leaving an older
    // one in use; the unsafe text itself is never passed on.
    emit(href ? { kind: 'url', href } : null);
  };

  return (
    <div className="flex flex-col gap-2">
      <div>
        <label htmlFor={`${uid}-mode`} className={labelClass}>Link</label>
        <select id={`${uid}-mode`} value={mode} onChange={(e) => handleMode(e.target.value)} className={fieldClass}>
          {allowNone && <option value="none">No link</option>}
          <option value={`page:${HOME_PAGE_ID}`}>Home</option>
          {pages.map((p) => (
            <option key={p.id} value={`page:${p.id}`}>{p.title || p.slug}</option>
          ))}
          {unavailableId && (
            <option value={`page:${unavailableId}`} disabled>Unavailable page</option>
          )}
          <option value="url">Outside address</option>
        </select>
      </div>
      {mode === 'url' && (
        <div>
          <label htmlFor={`${uid}-url`} className={labelClass}>Address</label>
          <input
            id={`${uid}-url`}
            type="text"
            value={text}
            onChange={(e) => handleText(e.target.value)}
            placeholder="https://"
            className={fieldClass}
          />
          {rejected && (
            <p className="mt-1 text-xs text-red-500" role="alert">
              Enter a full address starting with https:// or mailto:
            </p>
          )}
          {fallbackName && safeHref(text) === null && (
            <p className="mt-1 text-xs text-amber-700">
              Enter an address; until then this link points to {fallbackName}.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
