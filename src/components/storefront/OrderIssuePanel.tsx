'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { IssueConversation } from '@/components/storefront/IssueConversation';
import { useVisiblePoll } from '@/hooks/useVisiblePoll';
import { MESSAGES, MESSAGE_MAX, OUTCOMES, REASONS, statusLabel, type IssueReasonName } from '@/lib/issues/rules';
import type { IssueThread, IssueView } from '@/lib/issues/store';
import { cn } from '@/lib/utils';

const subCard = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
// Fixed colours, like the rest of the order page: they must read on any store theme.
const OUTLINE = 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900';
const FALLBACK = "Couldn't send that. Please try again.";
const POLL_MS = 30_000;

type Answer = 'confirm' | 'reopen' | 'withdraw';
type FieldError = { message: string; field: 'reason' | 'body' };

function isThread(data: unknown): data is IssueThread {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return Array.isArray(d.issues) && typeof d.canOpen === 'boolean' && typeof d.shopperName === 'string';
}

function errorOf(data: unknown): string {
  if (typeof data === 'object' && data !== null && typeof (data as { error?: unknown }).error === 'string') return (data as { error: string }).error;
  return FALLBACK;
}

const reasonLabel = (reason: IssueReasonName) => REASONS.find((r) => r.value === reason)?.label ?? 'Something else';
const issueTitle = (issue: IssueView) => `${reasonLabel(issue.reason)} · ${statusLabel(issue.status, issue.closeReason)}`;

// The shopper's side of an order's issues, on the order page: report a problem, talk it through with the store,
// answer a proposed resolution or withdraw. Checks for replies every 30 s while the page is visible.
export function OrderIssuePanel({ publicKey, number, hasVerifiedRefunds, onThread }: { publicKey: string; number: string; hasVerifiedRefunds?: boolean; onThread?: (thread: IssueThread) => void }) {
  const id = useId();
  const base = `/api/shopper/orders/${encodeURIComponent(number)}/issue`;
  const [thread, setThread] = useState<IssueThread | null>(null);
  // Tell the page about every thread it gets, polls included, so it can refresh the refund records.
  const report = useRef(onThread);
  report.current = onThread;
  useEffect(() => { if (thread) report.current?.(thread); }, [thread]);
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<IssueReasonName | ''>('');
  // The message box is its own state, so a poll replacing the thread never touches what the shopper is typing.
  const [text, setText] = useState('');
  const [error, setError] = useState<FieldError | null>(null);
  const [busy, setBusy] = useState(false);
  const [newReply, setNewReply] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [focusNext, setFocusNext] = useState<'box' | 'heading' | 'reason' | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const reasonRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  // Set when Withdraw is confirmed, so the closing dialog leaves focus for the panel to place.
  const withdrawing = useRef(false);
  // Responses are applied in request order: a read that started before a newer response landed is dropped.
  const seq = useRef(0);
  const applied = useRef(0);

  useEffect(() => {
    if (!focusNext) return;
    // The message box can be gone (a 409 re-read found the issue closed): the heading takes focus instead.
    const target = { box: boxRef.current ?? headingRef.current, heading: headingRef.current, reason: reasonRef.current }[focusNext];
    target?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const accept = useCallback((next: IssueThread) => {
    setThread(next);
    if (next.issues.some((i) => i.unread)) { setNewReply(true); setAnnounce(''); }
  }, []);

  const read = useCallback(async (poll: boolean) => {
    const n = ++seq.current;
    try {
      const res = await fetch(`${base}?store=${encodeURIComponent(publicKey)}${poll ? '&poll=1' : ''}`);
      const data: unknown = await res.json();
      if (n <= applied.current) return;
      if (res.ok && isThread(data)) {
        applied.current = n;
        accept(data);
        setLoad('ready');
        return;
      }
    } catch {
      // Falls through: a failed poll keeps what is shown; a failed first load says so.
    }
    if (!poll) setLoad((l) => (l === 'ready' ? l : 'error'));
  }, [base, publicKey, accept]);

  useEffect(() => { void read(false); }, [read, attempt]);

  // No poll while a write is under way; its response is the fresher thread.
  useVisiblePoll(() => { if (!busyRef.current) void read(true); }, POLL_MS, load === 'ready');

  const post = async (path: string, payload: Record<string, string>, after: 'box' | 'heading', done: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const n = ++seq.current;
    try {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: publicKey, ...payload }),
      });
      const data: unknown = await res.json().catch(() => ({}));
      if (res.ok && isThread(data)) {
        applied.current = Math.max(applied.current, n);
        setThread(data);
        setNewReply(false);
        setText('');
        setReason('');
        setReporting(false);
        setAnnounce(done);
        setFocusNext(after);
        return;
      }
      setError({ message: errorOf(data), field: 'body' });
      setFocusNext('box');
      // The issue moved on elsewhere (another tab, the store, the auto-close): show where it stands now.
      if (res.status === 409) {
        await read(false);
        setFocusNext('box');
      }
    } catch {
      setError({ message: FALLBACK, field: 'body' });
      setFocusNext('box');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const checkBody = (): string | null => {
    const body = text.trim();
    if (!body) return MESSAGES.writeMessage;
    if (body.length > MESSAGE_MAX) return MESSAGES.messageTooLong;
    return null;
  };

  const sendOpen = () => {
    if (!reason) { setError({ message: MESSAGES.chooseReason, field: 'reason' }); setFocusNext('reason'); return; }
    const problem = checkBody();
    if (problem) { setError({ message: problem, field: 'body' }); setFocusNext('box'); return; }
    void post('', { reason, body: text.trim() }, 'box', 'Problem reported.');
  };

  const sendReply = () => {
    const problem = checkBody();
    if (problem) { setError({ message: problem, field: 'body' }); setFocusNext('box'); return; }
    void post('/messages', { body: text.trim() }, 'box', 'Message sent.');
  };

  const answer = (value: Answer) => {
    const done = { confirm: 'You said this fixed it.', reopen: 'Reopened: not fixed.', withdraw: 'You withdrew this issue.' }[value];
    void post('/answer', { answer: value }, 'heading', done);
  };

  const headingId = `${id}-heading`;
  const heading = (title: string) => (
    <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-lg font-semibold [overflow-wrap:anywhere] focus:outline-none">{title}</h2>
  );

  if (load === 'loading') return null;
  if (load === 'error' || !thread) {
    return (
      <section aria-labelledby={headingId} className={subCard}>
        {heading('Problem with this order?')}
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm font-medium text-red-700">
          <span>Couldn&apos;t load this order&apos;s issues.</span>
          <Button type="button" size="sm" variant="outline" className="border-red-300 bg-white text-red-700 hover:bg-red-50 hover:text-red-700" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
        </div>
      </section>
    );
  }

  const current = thread.issues[0] ?? null;
  const active = current && current.status !== 'CLOSED' ? current : null;
  const earlier = thread.issues.slice(1);
  const showForm = !active && thread.canOpen && reporting;
  const proposalId = `${id}-proposal`;
  const reasonId = `${id}-reason`;
  const boxId = `${id}-message`;
  const errorId = `${id}-error`;
  const outcome = OUTCOMES.find((o) => o.value === (active?.outcome ?? 'OTHER'))?.label ?? 'Other';

  // Each part keeps its place in the tree, so the heading, the live region and the message box stay the same
  // elements as the state changes (focus and announcements are not lost when a form becomes a thread).
  return (
    <section aria-labelledby={headingId} className={subCard}>
      {heading(current ? `Problem: ${issueTitle(current)}` : 'Problem with this order?')}
      <div role="status">
        {newReply && <p className="mt-2 inline-flex rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-900">New reply from the store</p>}
        {announce && <span className="sr-only">{announce}</span>}
      </div>
      {current && <IssueConversation messages={current.messages} viewer="SHOPPER" shopperName={thread.shopperName} hasVerifiedRefunds={hasVerifiedRefunds} className="mt-3" />}
      {active?.status === 'PROPOSED' && (
        <section aria-labelledby={proposalId} className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950">
          <p id={proposalId} className="font-medium">{`The store marked this resolved: ${outcome}`}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => answer('confirm')}>That fixed it</Button>
            <Button type="button" size="sm" variant="outline" className={OUTLINE} disabled={busy} onClick={() => answer('reopen')}>Not fixed</Button>
          </div>
        </section>
      )}
      {!active && !thread.canOpen && <p className="mt-3 text-sm text-slate-700">{MESSAGES.windowClosed}</p>}
      {!active && thread.canOpen && !reporting && (
        <Button type="button" variant="outline" className={cn(OUTLINE, 'mt-3')} onClick={() => { setReporting(true); setError(null); setFocusNext('reason'); }}>Report a problem</Button>
      )}
      {showForm && (
        <div className="mt-3 flex flex-col gap-1">
          <Label htmlFor={reasonId}>What went wrong?</Label>
          <Select value={reason} onValueChange={(v) => { const r = REASONS.find((x) => x.value === v); setReason(r ? r.value : ''); if (error?.field === 'reason') setError(null); }}>
            <SelectTrigger
              ref={reasonRef}
              id={reasonId}
              className="border-slate-300 bg-white text-slate-900 sm:max-w-xs"
              aria-invalid={error?.field === 'reason' ? true : undefined}
              aria-describedby={error?.field === 'reason' ? errorId : undefined}
            >
              <SelectValue placeholder="Choose a reason" />
            </SelectTrigger>
            <SelectContent>
              {REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {(active || showForm) && (
        <div className="mt-3 flex flex-col gap-1">
          <Label htmlFor={boxId}>Message</Label>
          <Textarea
            ref={boxRef}
            id={boxId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder={active ? 'Write a reply…' : undefined}
            className="border-slate-300 bg-white text-slate-900"
            aria-invalid={error?.field === 'body' ? true : undefined}
            aria-describedby={error?.field === 'body' ? errorId : undefined}
          />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <Button type="button" disabled={busy} aria-busy={busy || undefined} onClick={active ? sendReply : sendOpen}>Send</Button>
            {active && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="outline" disabled={busy} className="border-red-200 bg-white text-red-700 hover:bg-red-50 hover:text-red-700">Withdraw issue</Button>
                </AlertDialogTrigger>
                {/* After Withdraw, focus goes to the heading (or the message box on an error), not to a button that is gone. */}
                <AlertDialogContent className="bg-white text-slate-900" onCloseAutoFocus={(e) => { if (withdrawing.current) { e.preventDefault(); withdrawing.current = false; } }}>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Withdraw this issue?</AlertDialogTitle>
                    <AlertDialogDescription>The store will see that you withdrew it.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep issue</AlertDialogCancel>
                    <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { withdrawing.current = true; answer('withdraw'); }}>Withdraw issue</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>
      )}
      {/* Outside the message box's block, so a 409 stays explained even when the re-read shows the issue closed;
          the typed text is kept and comes back with Report a problem. */}
      {error && <p id={errorId} role="alert" className="mt-2 text-sm font-medium text-red-700 [overflow-wrap:anywhere]">{error.message}</p>}
      {earlier.length > 0 && (
        <div className="mt-4 flex flex-col gap-2">
          {earlier.map((issue) => (
            <details key={issue.id} className="rounded-md border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-sm font-medium [overflow-wrap:anywhere]">{`Earlier problem: ${issueTitle(issue)}`}</summary>
              <IssueConversation messages={issue.messages} viewer="SHOPPER" shopperName={thread.shopperName} hasVerifiedRefunds={hasVerifiedRefunds} className="mt-3" />
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
