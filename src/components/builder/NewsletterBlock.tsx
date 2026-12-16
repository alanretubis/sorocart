'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { BlockLayout, NewsletterProps, StoreTheme } from '@/types/store';
import { backgroundOf, readableTextOn } from '@/lib/blockLayout';
import { NEWSLETTER_DEFAULTS } from '@/lib/storeContent';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { BlockShell } from './BlockShell';

interface NewsletterBlockProps extends NewsletterProps {
  layout: BlockLayout;
  theme: StoreTheme;
  // The store's handle: where a submission goes.
  handle: string;
  // False on the builder canvas; true in the draft preview. Either way nothing is sent.
  interactive: boolean;
  preview: boolean;
}

type Status = 'idle' | 'pending' | 'success' | 'invalid' | 'failed' | 'limited';

// The same shape check as the server; the server also trims and lower-cases.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

const INVALID_MESSAGE = 'Enter a valid email address.';
const LIMITED_MESSAGE = 'Too many sign-ups from here. Please wait a few minutes and try again.';
const FAILED_MESSAGE = "We couldn't sign you up right now. Please try again.";

// The storefront is themed by its owner, so the field keeps its own light colours (readable on any
// theme) and a blue ring with a white offset that shows on light and dark backgrounds.
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white';
const FIELD = `h-auto w-full min-w-0 p-2 text-base md:text-sm text-slate-900 bg-white border-slate-300 rounded-lg shadow-none placeholder:text-slate-500 disabled:opacity-60 ${FOCUS_RING}`;
// Messages carry their own background so they stay readable on any theme or block colour.
const MESSAGE = 'rounded-md px-3 py-2 text-sm break-words';

export const NewsletterBlock = ({ heading, intro, buttonLabel, successMessage, layout, theme, handle, interactive, preview }: NewsletterBlockProps) => {
  const id = useId();
  const fieldId = `${id}-email`;
  const alertId = `${id}-alert`;
  const noteId = `${id}-note`;
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  // Bumped on every error so a repeated message is announced again.
  const [attempt, setAttempt] = useState(0);
  const fieldRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  const disabled = !interactive || preview;
  const title = heading.trim();
  const text = intro.trim();
  const label = buttonLabel.trim() || NEWSLETTER_DEFAULTS.buttonLabel;
  const thanks = successMessage.trim() || NEWSLETTER_DEFAULTS.successMessage;

  // The form is replaced on success, so focus moves to the message rather than being lost.
  useEffect(() => {
    if (status === 'success') statusRef.current?.focus();
  }, [status]);

  const fail = (next: 'invalid' | 'failed' | 'limited') => {
    setStatus(next);
    setAttempt((n) => n + 1);
    fieldRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || status === 'pending') return;
    // Sent trimmed, with its letter case as typed; the server lower-cases it.
    const value = email.trim();
    if (value.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(value)) {
      fail('invalid');
      return;
    }
    setStatus('pending');
    try {
      const response = await fetch('/api/store/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: handle, email: value }),
      });
      if (response.ok) {
        setStatus('success');
      } else {
        fail(response.status === 429 ? 'limited' : 'failed');
      }
    } catch {
      fail('failed');
    }
  };

  const background = backgroundOf(layout);
  // The button follows the theme's primary colour, or the text colour of a coloured block. Its hover
  // underlines rather than fading, so a hovered button keeps its contrast.
  const accent = background ? readableTextOn(background) : theme.primaryColor;
  const error = status === 'invalid' ? INVALID_MESSAGE : status === 'failed' ? FAILED_MESSAGE : status === 'limited' ? LIMITED_MESSAGE : null;
  const describedBy = [error ? alertId : null, preview ? noteId : null].filter(Boolean).join(' ') || undefined;

  return (
    <BlockShell layout={layout} theme={theme} heading={title || undefined}>
      {text && <p className="-mt-2 mb-4 whitespace-pre-wrap break-words">{text}</p>}
      {status === 'success' ? (
        <p ref={statusRef} role="status" tabIndex={-1} className={`${MESSAGE} bg-green-50 text-green-800 focus:outline-none`}>
          {thanks}
        </p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex max-w-xl flex-col gap-2">
          <Label htmlFor={fieldId} className="text-sm font-medium">
            Email address
          </Label>
          {/* Wraps by the block's own width (not the viewport), so a narrow cell puts the button under the
              field; the field takes nearly all the spare room, and a wrapped button fills its line. */}
          <div className="flex flex-wrap gap-2">
            <Input
              ref={fieldRef}
              id={fieldId}
              type="email"
              name="email"
              autoComplete="email"
              maxLength={MAX_EMAIL_LENGTH}
              value={email}
              disabled={disabled}
              aria-invalid={status === 'invalid' ? true : undefined}
              aria-describedby={describedBy}
              onChange={(e) => setEmail(e.target.value)}
              className={`${FIELD} flex-[100_1_12rem]`}
            />
            <Button
              type="submit"
              disabled={disabled || status === 'pending'}
              className={`h-auto max-w-full flex-[1_0_auto] rounded-lg px-4 py-2 text-base font-semibold shadow-none hover:underline underline-offset-2 disabled:opacity-60 disabled:no-underline break-words whitespace-normal ${FOCUS_RING}`}
              style={{ backgroundColor: accent, color: readableTextOn(accent) }}
            >
              {/* A flex item, so it may shrink and break inside a very narrow block. */}
              <span className="min-w-0 break-words">{status === 'pending' ? 'Subscribing...' : label}</span>
            </Button>
          </div>
          {error && (
            <p key={attempt} id={alertId} role="alert" className={`${MESSAGE} bg-red-50 text-red-800`}>
              {error}
            </p>
          )}
          {preview && (
            <p id={noteId} className={`${MESSAGE} bg-amber-50 text-amber-900`}>
              Sign-ups are turned off in the preview.
            </p>
          )}
        </form>
      )}
    </BlockShell>
  );
};
