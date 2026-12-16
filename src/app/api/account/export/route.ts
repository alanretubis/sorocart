import { apiRoute } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { exportOwner } from '@/lib/account/exportOwner';

export const dynamic = 'force-dynamic';

// The signed-in owner's data as a JSON download.
export const GET = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const now = new Date();
  const parts = exportOwner(userId, now);
  // Read before answering, so a failure at the start is an error response and not a broken file.
  const first = await parts.next();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) { if (!first.done) controller.enqueue(encoder.encode(first.value)); },
    async pull(controller) {
      const next = await parts.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
    async cancel() { await parts.return(undefined); },
  });
  return new Response(body, { headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="sorocart-data-${now.toISOString().slice(0, 10)}.json"`,
  } });
});
