'use client';

import React, { useId, useState } from 'react';
import { BlockLayout } from '@/types/store';
import { backgroundOf, cornersClass, paddingClass, readableTextOn } from '@/lib/blockLayout';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';

// The storefront is themed by its owner, not by the shadcn tokens, so the
// controls override the primitives' token colours, size and radius with the
// storefront's long-standing look. Only the keyboard focus ring is new; it is a
// blue ring with a white offset so it shows on light and dark backgrounds.
const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white';
const FIELD = `inline-block h-auto w-full p-2 text-sm md:text-sm text-slate-800 bg-slate-50 border-slate-200 rounded-lg shadow-none ${FOCUS_RING}`;
const LABEL = 'block mb-1 text-xs leading-4 font-medium text-slate-500';

interface Props {
  // The store's handle: where a submission goes.
  handle: string;
  heading: string;
  intro: string;
  layout?: BlockLayout;
}

type SubmissionStatus = 'idle' | 'submitting' | 'success' | 'error';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ContactFormBlock = ({ handle, heading, intro, layout }: Props) => {
  const background = layout ? backgroundOf(layout) : null;
  const textStyle = background ? { color: readableTextOn(background) } : undefined;
  const fieldId = useId();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<SubmissionStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (name.trim() === '') {
      setStatus('error');
      setErrorMessage('Name is required');
      return;
    }

    if (message.trim() === '') {
      setStatus('error');
      setErrorMessage('Message is required');
      return;
    }

    if (!EMAIL_PATTERN.test(email)) {
      setStatus('error');
      setErrorMessage('A valid email is required');
      return;
    }

    setStatus('submitting');
    setErrorMessage(null);

    try {
      const response = await fetch('/api/store/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: handle, name, email, message }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setStatus('error');
        setErrorMessage(data?.error ?? 'Failed to send message');
        return;
      }

      setName('');
      setEmail('');
      setMessage('');
      setStatus('success');
      setErrorMessage(null);
    } catch {
      setStatus('error');
      setErrorMessage('Failed to send message');
    }
  };

  return (
    // stopPropagation on keydown is a defensive guard: it keeps Space/Enter typed
    // in the form's fields from bubbling to any dnd-kit KeyboardSensor listener
    // on an ancestor (the canvas scopes drag listeners to a handle, but this
    // block must stay safe regardless of where it is rendered).
    <div
      className={`${layout ? paddingClass(layout, 'p-6') : 'p-6'} bg-white ${layout ? cornersClass(layout, 'rounded-2xl') : 'rounded-2xl'} shadow-sm border border-slate-200 max-w-md mx-auto my-4`}
      style={background ? { backgroundColor: background, color: readableTextOn(background) } : undefined}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {heading && <h3 className="font-bold text-slate-800 mb-2 break-words" style={textStyle}>{heading}</h3>}
      {intro && <p className="text-sm text-slate-600 mb-4 whitespace-pre-wrap break-words" style={textStyle}>{intro}</p>}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div>
          <Label htmlFor={`${fieldId}-name`} className={LABEL} style={textStyle}>Name</Label>
          <Input
            id={`${fieldId}-name`}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={FIELD}
          />
        </div>

        <div>
          <Label htmlFor={`${fieldId}-email`} className={LABEL} style={textStyle}>Email</Label>
          <Input
            id={`${fieldId}-email`}
            type="text"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={FIELD}
          />
        </div>

        <div>
          <Label htmlFor={`${fieldId}-message`} className={LABEL} style={textStyle}>Message</Label>
          <Textarea
            id={`${fieldId}-message`}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className={FIELD}
            rows={4}
          />
        </div>

        {status === 'error' && errorMessage && (
          <p className="text-xs text-red-500">{errorMessage}</p>
        )}

        {status === 'success' && (
          <p className="text-xs text-green-600">Message sent. Thank you!</p>
        )}

        <Button
          type="submit"
          disabled={status === 'submitting'}
          className={`mt-1 h-auto w-full px-0 py-2 text-base font-normal bg-blue-600 text-white rounded shadow-none hover:bg-blue-700 transition disabled:opacity-60 ${FOCUS_RING}`}
        >
          {status === 'submitting' ? 'Sending...' : 'Send Message'}
        </Button>
      </form>
    </div>
  );
};
