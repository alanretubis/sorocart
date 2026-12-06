import type { Cadence } from './view';

// Renewal dates use UTC and clamp to the last day of shorter months.
export function nextRenewal(now: Date, cadence: Cadence) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + (cadence === 'MONTHLY' ? 1 : 12), 1));
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(now.getUTCDate(), lastDay));
  return next;
}
