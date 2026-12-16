// Next.js also compiles this file for the Edge runtime, which has no Prisma or `node:` modules. Keep every import of
// server code inside an `if (process.env.NEXT_RUNTIME === 'nodejs')` block: webpack drops that block from the Edge
// bundle, but not code after an early return, and `next dev` then fails on every page.

const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

// The wait before retry number `failures` (1-based): 5 s, doubling, at most 5 minutes.
export function backfillRetryDelayMs(failures: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);
}

// Runs the backfill; on failure logs it and tries again later in the background, until one run succeeds.
// Never rejects. Until then, owner reads and first saves heal the stores they touch (src/lib/stores/create.ts).
async function backfillUntilDone(failures: number): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { log, logError } = await import('@/lib/log');
    try {
      const { backfillStoreHandles } = await import('@/lib/stores/backfill');
      const { assigned } = await backfillStoreHandles();
      log('info', 'store handles assigned', { assigned });
    } catch (error) {
      const delay = backfillRetryDelayMs(failures + 1);
      logError('store handle backfill failed', error, { retryInSeconds: delay / 1000 });
      setTimeout(() => { void backfillUntilDone(failures + 1); }, delay);
    }
  }
}

// Runs once when a server instance starts. The first backfill run finishes before the instance serves
// requests; if it fails, the retries run in the background and do not hold up startup.
export async function register(): Promise<void> {
  await backfillUntilDone(0);
}

// Failures while rendering a page. API routes catch and log their own.
export async function onRequestError(error: unknown, request: { method: string }, context: { routePath: string }): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logError } = await import('@/lib/log');
    // The route's pattern, not its address: that can hold a wallet.
    logError('page failed', error, { method: request.method, route: context.routePath });
  }
}
