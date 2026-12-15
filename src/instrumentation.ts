const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

// The wait before retry number `failures` (1-based): 5 s, doubling, at most 5 minutes.
export function backfillRetryDelayMs(failures: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);
}

// Runs the backfill; on failure logs it and tries again later in the background, until one run succeeds.
// Never rejects. Until then, owner reads and first saves heal the stores they touch (src/lib/stores/create.ts).
async function backfillUntilDone(failures: number): Promise<void> {
  try {
    // Imported here so the Edge bundle never pulls in Prisma.
    const { backfillStoreHandles } = await import('@/lib/stores/backfill');
    const { assigned } = await backfillStoreHandles();
    console.log(`store handles assigned: ${assigned}`);
  } catch (error) {
    const delay = backfillRetryDelayMs(failures + 1);
    console.error(`store handle backfill failed; retrying in ${delay / 1000} s:`, error);
    setTimeout(() => { void backfillUntilDone(failures + 1); }, delay);
  }
}

// Runs once when a server instance starts. The first backfill run finishes before the instance serves
// requests; if it fails, the retries run in the background and do not hold up startup.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  await backfillUntilDone(0);
}
