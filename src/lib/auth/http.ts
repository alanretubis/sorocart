import { NextResponse } from 'next/server';
import { logRequest, setLogError } from '@/lib/log';

// `code` is a stable, machine-readable reason (for example 'wallet_required') that clients branch on
// instead of the message; apiRoute writes it next to `error` in the JSON body.
export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string, public readonly retryAfterSeconds?: number) { super(message); }
}

// Writes one log line per request, with the cause of an unexpected failure, which the caller is never told.
// Apply no-store to failures too; private responses must never be cached.
export function apiRoute<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return (...args: Args): Promise<Response> => logRequest(args[0] instanceof Request ? args[0] : undefined, async () => {
    let response: Response;
    try { response = await handler(...args); }
    catch (error) {
      if (error instanceof ApiError) {
        response = NextResponse.json({ error: error.message, ...(error.code ? { code: error.code } : {}) }, { status: error.status });
        if (error.retryAfterSeconds !== undefined) response.headers.set('Retry-After', String(error.retryAfterSeconds));
      } else {
        setLogError(error);
        response = NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
      }
    }
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Vary', 'Cookie');
    return response;
  });
}

// Bound the stream, not just Content-Length or a fully buffered body.
export async function readJson(request: Request, maxBytes = 1024 * 1024): Promise<Record<string, unknown>> {
  return readJsonBody(request, maxBytes, false);
}

// For methods whose body is optional (DELETE): no body, or an empty one, reads as {}.
export async function readOptionalJson(request: Request, maxBytes = 1024): Promise<Record<string, unknown>> {
  return readJsonBody(request, maxBytes, true);
}

async function readJsonBody(request: Request, maxBytes: number, optional: boolean): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) {
    if (optional) return {};
    throw new ApiError(400, 'Invalid request');
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new ApiError(413, 'Request too large'); }
      chunks.push(next.value);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'Invalid request');
  } finally { reader.releaseLock(); }
  if (optional && size === 0) return {};
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ApiError(400, 'Invalid request'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'Invalid request');
  return body as Record<string, unknown>;
}
