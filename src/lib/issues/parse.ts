import { ApiError } from '@/lib/auth/http';
import { MESSAGES, MESSAGE_MAX, OUTCOMES, REASONS, type IssueOutcomeName, type IssueReasonName } from './rules';

// Message text is kept exactly as typed (trimmed); it is only ever rendered as text, never as markup.
export function parseMessage(input: unknown): string {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) throw new ApiError(400, MESSAGES.writeMessage);
  if (text.length > MESSAGE_MAX) throw new ApiError(400, MESSAGES.messageTooLong);
  return text;
}

export function parseReason(input: unknown): IssueReasonName {
  const found = REASONS.find((r) => r.value === input);
  if (!found) throw new ApiError(400, MESSAGES.chooseReason);
  return found.value;
}

export function parseOutcome(input: unknown): IssueOutcomeName {
  const found = OUTCOMES.find((o) => o.value === input);
  if (!found) throw new ApiError(400, MESSAGES.chooseOutcome);
  return found.value;
}
