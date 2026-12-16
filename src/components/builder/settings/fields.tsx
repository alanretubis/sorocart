'use client';

import { PicturePicker } from '../uploads/PicturePicker';
import React, { useEffect, useRef, useState } from 'react';
import { BlockLayout, BlockSpan, ImageAspect } from '@/types/store';
import { MAX_URL, safeImageSrc } from '@/lib/storeContent';
import { HEX_COLOR } from '@/lib/blockLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export const fieldClass = 'bg-slate-50 text-slate-800';
export const labelClass = 'text-xs font-medium text-slate-500 block mb-1';

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  max: number;
  multiline?: boolean;
  // Helper text under the field, read out with it.
  hint?: string;
  onChange: (value: string) => void;
}

export const TextField = ({ id, label, value, max, multiline, hint, onChange }: TextFieldProps) => {
  const describedBy = hint ? `${id}-hint` : undefined;
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>{label}</Label>
      {multiline ? (
        <Textarea id={id} value={value} maxLength={max} rows={5} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
      ) : (
        <Input id={id} type="text" value={value} maxLength={max} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
      )}
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-amber-700">{hint}</p>}
    </div>
  );
};

export const ASPECT_LABELS: Record<ImageAspect, string> = { auto: 'Auto', '1:1': 'Square (1:1)', '4:3': 'Landscape (4:3)', '16:9': 'Wide (16:9)' };

// The address is saved as typed (the server refuses a bad one). The field is marked invalid
// at once, but the message waits until the owner leaves the field, so a half-typed address
// is not announced as an error.
export const AddressField = ({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) => {
  const [left, setLeft] = useState(false);
  const invalid = value.trim() !== '' && !safeImageSrc(value.trim());
  const showMessage = invalid && left;
  return (
    <div>
      <Label id={`${id}-label`} htmlFor={id} className={labelClass}>{label}</Label>
      <Input
        id={id}
        type="text"
        value={value}
        maxLength={MAX_URL}
        placeholder="https://"
        aria-invalid={invalid}
        aria-describedby={showMessage ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setLeft(true)}
        className={fieldClass}
      />
      {showMessage && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-600">
          Use an address that starts with https://
        </p>
      )}
      <PicturePicker describedBy={`${id}-label`} onSelect={onChange} />
    </div>
  );
};

export const SPAN_LABELS: Record<BlockSpan, string> = {
  3: 'Quarter (3 of 12)',
  4: 'Third (4 of 12)',
  6: 'Half (6 of 12)',
  8: 'Two thirds (8 of 12)',
  9: 'Three quarters (9 of 12)',
  12: 'Full width (12 of 12)',
};
export const MIN_HEIGHT_LABELS: Record<BlockLayout['minHeight'], string> = { auto: 'Auto', sm: 'Small', md: 'Medium', lg: 'Large' };
export const PADDING_LABELS: Record<BlockLayout['padding'], string> = { default: 'Block default', none: 'None', compact: 'Compact', spacious: 'Spacious' };
export const CORNER_LABELS: Record<BlockLayout['corners'], string> = { default: 'Block default', square: 'Square', rounded: 'Rounded' };

interface ChoiceProps<T extends string | number> {
  id: string;
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}

export function Choice<T extends string | number>({ id, label, value, options, labels, onChange }: ChoiceProps<T>) {
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>{label}</Label>
      <Select
        value={String(value)}
        onValueChange={(v) => {
          const next = options.find((o) => String(o) === v);
          if (next !== undefined) onChange(next);
        }}
      >
        <SelectTrigger id={id} className={fieldClass}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={String(o)} value={String(o)}>{labels[o]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface ColorFieldProps {
  id: string;
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  // Told whenever the typed text stops or starts being a valid colour.
  onInvalidChange?: (invalid: boolean) => void;
}

// A #rrggbb colour as text, a native picker and Clear. Only a valid colour (or nothing) is reported;
// a half-typed one stays in the field with an error until it is fixed.
export const ColorField = ({ id, label, value, onChange, onInvalidChange }: ColorFieldProps) => {
  const [text, setText] = useState(value ?? '');
  // The last colour this field reported, to tell an outside change from its own echo.
  const emitted = useRef<string | null>(value);
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    setText(value ?? '');
  }, [value]);
  const trimmed = text.trim();
  const invalid = trimmed !== '' && !HEX_COLOR.test(trimmed);
  useEffect(() => {
    onInvalidChange?.(invalid);
  }, [invalid, onInvalidChange]);
  const emit = (next: string | null) => {
    emitted.current = next;
    onChange(next);
  };
  return (
    <div>
      <Label htmlFor={id} className={labelClass}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="text"
          value={text}
          maxLength={7}
          placeholder="#rrggbb"
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={fieldClass}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            if (v.trim() === '') emit(null);
            else if (HEX_COLOR.test(v.trim())) emit(v.trim());
          }}
        />
        <input
          type="color"
          aria-label={`${label} picker`}
          className="h-9 w-10 shrink-0 cursor-pointer rounded-md border border-slate-200 bg-slate-50 p-1"
          value={value && HEX_COLOR.test(value) ? value.toLowerCase() : '#ffffff'}
          onChange={(e) => {
            setText(e.target.value);
            emit(e.target.value);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Clear ${label.toLowerCase()}`}
          disabled={text === ''}
          onClick={() => {
            setText('');
            emit(null);
          }}
        >
          Clear
        </Button>
      </div>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-600">
          Enter a colour like #1a2b3c.
        </p>
      )}
    </div>
  );
};
