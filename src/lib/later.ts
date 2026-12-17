import { after } from 'next/server';

// Runs `work` once the answer is sent, so nobody waits for it. Outside a request (unit tests) it starts at once.
export function later(work: () => Promise<unknown>): void {
  const quiet = async () => { try { await work(); } catch { /* done on a later look */ } };
  try { after(quiet); } catch { void quiet(); }
}
