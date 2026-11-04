'use client';

import React, { useState } from 'react';

interface Props {
  publicKey: string;
  heading: string;
  intro: string;
}

type SubmissionStatus = 'idle' | 'submitting' | 'success' | 'error';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ContactFormBlock = ({ publicKey, heading, intro }: Props) => {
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
        body: JSON.stringify({ publicKey, name, email, message }),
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
      className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 max-w-md mx-auto my-4"
      onKeyDown={(e) => e.stopPropagation()}
    >
      {heading && <h3 className="font-bold text-slate-800 mb-2 break-words">{heading}</h3>}
      {intro && <p className="text-sm text-slate-600 mb-4 whitespace-pre-wrap break-words">{intro}</p>}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full p-2 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Email</label>
          <input
            type="text"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full p-2 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Message</label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-2 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
            rows={4}
          />
        </div>

        {status === 'error' && errorMessage && (
          <p className="text-xs text-red-500">{errorMessage}</p>
        )}

        {status === 'success' && (
          <p className="text-xs text-green-600">Message sent. Thank you!</p>
        )}

        <button
          type="submit"
          disabled={status === 'submitting'}
          className="mt-1 w-full py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition disabled:opacity-60"
        >
          {status === 'submitting' ? 'Sending...' : 'Send Message'}
        </button>
      </form>
    </div>
  );
};
