// Runs once when a server instance starts, before it serves requests.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    // Imported here so the Edge bundle never pulls in Prisma.
    const { backfillStoreHandles } = await import('@/lib/stores/backfill');
    const { assigned } = await backfillStoreHandles();
    console.log(`store handles assigned: ${assigned}`);
  } catch (error) {
    console.error('store handle backfill failed:', error);
  }
}
