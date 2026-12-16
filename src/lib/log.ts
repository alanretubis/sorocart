import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

// One JSON object per line, for the host's log viewer. Nothing a person typed is logged: no bodies, queries or cookies,
// and personal values that end up in an error's text are blanked.

type Level = 'info' | 'warn' | 'error';
interface RequestContext { requestId: string; storeId?: string; error?: unknown }

const context = new AsyncLocalStorage<RequestContext>();

const SECRETS: [RegExp, string][] = [
  [/\/\/[^\s/@]+@/g, '//[credentials]@'],
  [/[^\s@"'`<>()]+@[^\s@"'`<>()]+\.[^\s@"'`<>()]+/g, '[email]'],
  [/\b[GS][A-Z2-7]{55}\b/g, '[wallet]'],
  [/\b\d{8}\b/g, '[code]'],
];
export const redact = (text: string): string => SECRETS.reduce((t, [pattern, label]) => t.replace(pattern, label), text);

export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { name: typeof error };
  const { code } = error as { code?: unknown };
  // Prisma prints the whole query, values included, above its last line.
  const message = redact(error.message.trim().split('\n').at(-1) ?? '').slice(0, 300);
  const stack = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => line.trim());
  return { name: error.name, ...(typeof code === 'string' ? { code } : {}), message, stack };
}

export function log(level: Level, message: string, fields: Record<string, unknown> = {}): void {
  const current = context.getStore();
  const line = JSON.stringify({
    time: new Date().toISOString(), level, message,
    ...(current ? { requestId: current.requestId, ...(current.storeId ? { storeId: current.storeId } : {}) } : {}),
    ...fields,
  });
  (level === 'error' ? console.error : console.log)(line);
}

export const logError = (message: string, error: unknown, fields: Record<string, unknown> = {}): void =>
  log('error', message, { ...fields, error: describeError(error) });

// Names the store the current request is about, once it is known.
export function setLogStore(storeId: string | null | undefined): void {
  const current = context.getStore();
  if (current && storeId) current.storeId = storeId;
}

// Attaches the cause of a 500 to the current request's line.
export function setLogError(error: unknown): void {
  const current = context.getStore();
  if (current) current.error = error; else logError('request failed', error);
}

// Runs a route and writes its line. The same id goes back to the caller, so a person can quote it.
export async function logRequest(request: Request | undefined, run: () => Promise<Response>): Promise<Response> {
  const current: RequestContext = { requestId: randomUUID() };
  return context.run(current, async () => {
    const started = performance.now();
    const response = await run();
    response.headers.set('X-Request-Id', current.requestId);
    const { status } = response;
    log(status >= 500 ? 'error' : status === 429 ? 'warn' : 'info', 'request', {
      // Without the query, which can hold sign-in codes.
      ...(request ? { method: request.method, path: redact(new URL(request.url).pathname) } : {}),
      status, ms: Math.round(performance.now() - started),
      ...(current.error !== undefined ? { error: describeError(current.error) } : {}),
    });
    return response;
  });
}
