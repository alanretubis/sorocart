'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { IssueConversation } from '@/components/storefront/IssueConversation';
import { useVisiblePoll } from '@/hooks/useVisiblePoll';
import {
  MESSAGES, MESSAGE_MAX, OUTCOMES, REASONS, statusLabel,
  type IssueCloseReasonName, type IssueOutcomeName, type IssueReasonName, type IssueStatusName,
} from '@/lib/issues/rules';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';
import type { IssueThread } from '@/lib/issues/store';
import type { OwnerOrderView } from '@/lib/ownerOrders';
import { cn } from '@/lib/utils';

// The order card is a fixed white card in both themes, so everything here uses fixed slate colours (no dark: variants).
const OUTLINE = 'border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900';
const FIELD = 'border-slate-300 bg-white text-slate-900';
const FALLBACK = "Couldn't send that. Please try again.";
const POLL_MS = 30_000;
const SESSION_EXPIRED = 'sorocart-session-expired';

type Summary = NonNullable<OwnerOrderView['issue']>;
type Field = 'reply' | 'outcome' | 'propose';
type Focus = 'reply' | 'heading' | 'outcome' | 'propose';

function isThread(data: unknown): data is IssueThread {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return Array.isArray(d.issues) && typeof d.canOpen === 'boolean' && typeof d.shopperName === 'string';
}

function errorOf(data: unknown): string {
  if (typeof data === 'object' && data !== null && typeof (data as { error?: unknown }).error === 'string') return (data as { error: string }).error;
  return FALLBACK;
}

const issueLine = (issue: { reason: IssueReasonName; status: IssueStatusName; closeReason: IssueCloseReasonName | null }) =>
  `${REASONS.find((r) => r.value === issue.reason)?.label ?? 'Something else'} · ${statusLabel(issue.status, issue.closeReason)}`;

const checkBody = (text: string): string | null => {
  const body = text.trim();
  if (!body) return MESSAGES.writeMessage;
  if (body.length > MESSAGE_MAX) return MESSAGES.messageTooLong;
  return null;
};

// The owner's side of an order's issue, on the order's card: the reason and status, and on request the conversation,
// a reply box and Mark resolved. Opening it marks it read; while open it checks for new messages every 30 s.
export function OwnerIssueSection({ publicKey, storeId = null, number, summary, onRead, hasVerifiedRefunds = false }: {
  // The signed-in account (its id): everything here belongs to it, and every request names it.
  publicKey: string | null;
  // The order's store (null: the owner's first store); reads name it in the query, writes in the body.
  storeId?: string | null;
  number: number;
  summary: Summary;
  onRead?: (number: number) => void;
  hasVerifiedRefunds?: boolean;
}) {
  const id = useId();
  const base = `/api/store/orders/${number}/issue`;
  const [open, setOpen] = useState(false);
  // Read at least once in this session: the list's unread marker no longer applies.
  const [seen, setSeen] = useState(false);
  const [thread, setThread] = useState<IssueThread | null>(null);
  const [load, setLoad] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  // The last read was refused because the session is another account's now: no more polling, and it says so.
  const [refused, setRefused] = useState(false);
  // Typed text lives in its own state, so a poll replacing the thread never touches it.
  const [replyText, setReplyText] = useState('');
  const [proposing, setProposing] = useState(false);
  const [outcome, setOutcome] = useState<IssueOutcomeName | ''>('');
  const [proposeText, setProposeText] = useState('');
  const [error, setError] = useState<{ message: string; field: Field } | null>(null);
  const [busy, setBusy] = useState(false);
  const [newMessage, setNewMessage] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [focusNext, setFocusNext] = useState<Focus | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const outcomeRef = useRef<HTMLButtonElement>(null);
  const proposeRef = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);
  const activeKey = useRef(publicKey);
  activeKey.current = publicKey;
  // Responses are applied in request order: a read that started before a newer response landed is dropped.
  const seq = useRef(0);
  const applied = useRef(0);

  useEffect(() => {
    if (!focusNext) return;
    // A box can be gone (a 409 re-read found the issue closed): the heading takes focus instead.
    const target = {
      reply: replyRef.current, heading: headingRef.current, outcome: outcomeRef.current, propose: proposeRef.current,
    }[focusNext] ?? headingRef.current;
    target?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const read = useCallback(async (poll: boolean) => {
    const key = publicKey;
    if (key === null) return;
    const n = ++seq.current;
    try {
      const query = new URLSearchParams();
      if (storeId) query.set('storeId', storeId);
      if (poll) query.set('poll', '1');
      const search = query.toString();
      const res = await ownerFetch(key, search ? `${base}?${search}` : base);
      // A response for a wallet that has since signed out is dropped.
      if (activeKey.current !== key) return;
      if (res.status === 401) window.dispatchEvent(new Event(SESSION_EXPIRED));
      const data: unknown = await res.json();
      if (n <= applied.current) return;
      setRefused(isAccountChanged(data));
      if (res.ok && isThread(data)) {
        applied.current = n;
        setThread(data);
        setLoad('ready');
        if (!poll) {
          // A person's view: the server marked it read, so the list's marker no longer applies.
          setSeen(true);
          setNewMessage(false);
          onRead?.(number);
        } else if (data.issues.some((i) => i.unread)) {
          setNewMessage(true);
          setAnnounce('');
        }
        return;
      }
    } catch {
      // Falls through: a failed poll keeps what is shown; a failed load says so.
    }
    if (!poll) setLoad((l) => (l === 'ready' ? l : 'error'));
  }, [base, publicKey, storeId, number, onRead]);

  // No poll while a write is under way; its response is the fresher thread.
  useVisiblePoll(() => { if (!busyRef.current) void read(true); }, POLL_MS, open && load === 'ready' && !refused);

  const toggle = () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (load !== 'ready') setLoad('loading');
    void read(false);
  };

  const post = async (path: string, payload: Record<string, string>, field: Field, done: string, after: () => void) => {
    const key = publicKey;
    if (busyRef.current || key === null) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const n = ++seq.current;
    try {
      const res = await ownerFetch(key, `${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(storeId ? { ...payload, storeId } : payload),
      });
      if (activeKey.current !== key) return;
      if (res.status === 401) window.dispatchEvent(new Event(SESSION_EXPIRED));
      const data: unknown = await res.json().catch(() => ({}));
      if (res.ok && isThread(data)) {
        applied.current = Math.max(applied.current, n);
        setThread(data);
        setNewMessage(false);
        after();
        setAnnounce(done);
        setFocusNext('reply');
        return;
      }
      setError({ message: errorOf(data), field });
      setFocusNext(field);
      // The issue moved on (the shopper answered or withdrew): show where it stands now, keeping the typed text.
      // Not when the session is another account's now: that read would be refused too.
      if (res.status === 409 && !isAccountChanged(data)) {
        await read(false);
        setFocusNext(field);
      }
    } catch {
      setError({ message: FALLBACK, field });
      setFocusNext(field);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const sendReply = () => {
    const problem = checkBody(replyText);
    if (problem) { setError({ message: problem, field: 'reply' }); setFocusNext('reply'); return; }
    void post('/messages', { body: replyText.trim() }, 'reply', 'Reply sent.', () => setReplyText(''));
  };

  const sendProposal = () => {
    if (!outcome) { setError({ message: MESSAGES.chooseOutcome, field: 'outcome' }); setFocusNext('outcome'); return; }
    const problem = checkBody(proposeText);
    if (problem) { setError({ message: problem, field: 'propose' }); setFocusNext('propose'); return; }
    void post('/propose', { outcome, body: proposeText.trim() }, 'propose', 'Marked resolved.', () => {
      setProposeText('');
      setOutcome('');
      setProposing(false);
    });
  };

  const current = thread?.issues[0] ?? null;
  const active = current && current.status !== 'CLOSED' ? current : null;
  const earlier = thread?.issues.slice(1) ?? [];
  const headingId = `${id}-heading`;
  const panelId = `${id}-conversation`;
  const errorId = `${id}-error`;
  const replyId = `${id}-reply`;
  const outcomeId = `${id}-outcome`;
  const proposeId = `${id}-propose`;
  const showMarker = (summary.unread && !seen) || newMessage;
  const showProposal = open && load === 'ready' && active?.status === 'OPEN' && proposing;
  // One composer at a time: the reply box steps aside while Mark resolved is open (its text is kept).
  const showReply = open && load === 'ready' && active !== null && !showProposal;
  const describedBy = (field: Field) => (error?.field === field ? errorId : undefined);
  const invalid = (field: Field) => (error?.field === field ? true : undefined);

  return (
    <section aria-labelledby={headingId} className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} ref={headingRef} tabIndex={-1} className="text-base font-semibold focus:outline-none">Issue</h3>
        <Button type="button" size="sm" variant="outline" className={OUTLINE} aria-expanded={open} aria-controls={panelId} onClick={toggle}>
          {open ? 'Hide conversation' : 'Show conversation'}
        </Button>
      </div>
      <p className="mt-1 text-sm [overflow-wrap:anywhere]">{issueLine(current ?? summary)}</p>
      <div role="status">
        {showMarker && <p className="mt-2 inline-flex rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-900">New message</p>}
        {announce && <span className="sr-only">{announce}</span>}
      </div>
      <div id={panelId} aria-busy={open && load === 'loading' ? true : undefined}>
        {open && load === 'loading' && <p className="mt-3 text-sm text-slate-600">Loading conversation…</p>}
        {open && load === 'error' && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm font-medium text-red-700">
            <span>{refused ? ACCOUNT_CHANGED_MESSAGE : "Couldn't load this conversation."}</span>
            <Button type="button" size="sm" variant="outline" className="border-red-300 bg-white text-red-700 hover:bg-red-50 hover:text-red-700"
              onClick={() => { setLoad('loading'); void read(false); }}>
              Try again
            </Button>
          </div>
        )}
        {open && load === 'ready' && thread && (
          <>
            {current && <IssueConversation messages={current.messages} viewer="OWNER" shopperName={thread.shopperName} hasVerifiedRefunds={hasVerifiedRefunds} className="mt-3" />}
            {active?.status === 'PROPOSED' && <p className="mt-3 text-sm font-medium">Waiting for the shopper to confirm.</p>}
            {showReply && (
              <div className="mt-3 flex flex-col gap-1">
                <Label htmlFor={replyId}>Message</Label>
                <Textarea
                  ref={replyRef}
                  id={replyId}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  placeholder="Write a reply…"
                  className={FIELD}
                  aria-invalid={invalid('reply')}
                  aria-describedby={describedBy('reply')}
                />
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={busy} aria-busy={busy || undefined} onClick={sendReply}>Reply</Button>
                  {active?.status === 'OPEN' && (
                    <Button type="button" size="sm" variant="outline" className={OUTLINE} disabled={busy}
                      onClick={() => { setProposing(true); setError(null); setFocusNext('outcome'); }}>
                      Mark resolved
                    </Button>
                  )}
                </div>
              </div>
            )}
            {showProposal && (
              <div role="group" aria-label="Mark resolved" className="mt-3 flex flex-col gap-1 rounded-md border border-slate-200 bg-white p-3">
                <Label htmlFor={outcomeId}>Outcome</Label>
                <Select value={outcome} onValueChange={(v) => { const o = OUTCOMES.find((x) => x.value === v); setOutcome(o ? o.value : ''); if (error?.field === 'outcome') setError(null); }}>
                  <SelectTrigger ref={outcomeRef} id={outcomeId} className={cn(FIELD, 'sm:max-w-xs')} aria-invalid={invalid('outcome')} aria-describedby={describedBy('outcome')}>
                    <SelectValue placeholder="Choose an outcome" />
                  </SelectTrigger>
                  <SelectContent>
                    {OUTCOMES.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                {outcome === 'REFUNDED' && <p className="text-sm text-slate-600">This tells the shopper you refunded them. To show a verified refund, also record its transaction under Refund records.</p>}
                <Label htmlFor={proposeId} className="mt-2">Message</Label>
                <Textarea
                  ref={proposeRef}
                  id={proposeId}
                  value={proposeText}
                  onChange={(e) => setProposeText(e.target.value)}
                  rows={3}
                  required
                  aria-required="true"
                  placeholder="Tell the shopper what you did…"
                  className={FIELD}
                  aria-invalid={invalid('propose')}
                  aria-describedby={describedBy('propose')}
                />
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={busy} aria-busy={busy || undefined} onClick={sendProposal}>Mark resolved</Button>
                  <Button type="button" size="sm" variant="outline" className={OUTLINE} disabled={busy}
                    onClick={() => { setProposing(false); setError(null); setFocusNext('reply'); }}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            {/* Outside the composer, so a 409 stays explained even when the re-read shows the issue closed. */}
            {error && <p id={errorId} role="alert" className="mt-2 text-sm font-medium text-red-700 [overflow-wrap:anywhere]">{error.message}</p>}
            {refused && !error && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{ACCOUNT_CHANGED_MESSAGE}</p>}
            {earlier.length > 0 && (
              <div className="mt-4 flex flex-col gap-2">
                {earlier.map((issue) => (
                  <details key={issue.id} className="rounded-md border border-slate-200 bg-white p-3">
                    <summary className="cursor-pointer text-sm font-medium [overflow-wrap:anywhere]">{`Earlier issue: ${issueLine(issue)}`}</summary>
                    <IssueConversation messages={issue.messages} viewer="OWNER" shopperName={thread.shopperName} hasVerifiedRefunds={hasVerifiedRefunds} className="mt-3" />
                  </details>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
