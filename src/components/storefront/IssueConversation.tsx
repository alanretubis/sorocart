import React from 'react';
import { authorName, eventLine, type IssueViewer } from '@/lib/issues/rules';
import type { IssueMessageView } from '@/lib/issues/store';
import { cn } from '@/lib/utils';

// Bodies are plain text nodes: never parsed as markup, wrapped even when one word is very long.
const BODY = 'whitespace-pre-wrap text-sm [overflow-wrap:anywhere]';

export function formatIssueTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

// One issue's conversation, oldest first; shared by the shopper's order page and the owner's order card.
export function IssueConversation({ messages, viewer, shopperName, className, hasVerifiedRefunds }: {
  messages: IssueMessageView[];
  viewer: IssueViewer;
  shopperName: string;
  className?: string;
  /** Undefined while the order's refund records are not known: nothing is claimed either way. */
  hasVerifiedRefunds?: boolean;
}) {
  return (
    <ol aria-label="Conversation" className={cn('flex flex-col gap-3', className)}>
      {messages.map((m) => {
        const when = <time dateTime={m.createdAt} className="text-xs text-slate-600">{formatIssueTime(m.createdAt)}</time>;
        if (m.event) {
          return (
            <li key={m.id} className="min-w-0 border-l-2 border-slate-300 pl-3">
              <p className="text-sm font-medium [overflow-wrap:anywhere]">{eventLine(m.event, m.outcome, viewer)}</p>
              {m.event === 'PROPOSED' && m.outcome === 'REFUNDED' && hasVerifiedRefunds !== undefined && <p className="mt-1 text-sm text-slate-600">{hasVerifiedRefunds ? 'Store reported a refund. Check the order’s refund records for verified amounts and transactions.' : 'Store reported a refund — no verified transaction recorded.'}</p>}
              {when}
              {m.event === 'PROPOSED' && m.body && <p className={cn(BODY, 'mt-1')}>{m.body}</p>}
            </li>
          );
        }
        return (
          <li key={m.id} className="min-w-0 rounded-md border border-slate-200 bg-white p-3">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-semibold [overflow-wrap:anywhere]">{authorName(m.author, viewer, shopperName)}</span>
              {when}
            </p>
            <p className={cn(BODY, 'mt-1')}>{m.body}</p>
          </li>
        );
      })}
    </ol>
  );
}
