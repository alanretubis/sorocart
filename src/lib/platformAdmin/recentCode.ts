import { ApiError } from '@/lib/auth/http';
import type { PlatformAdmin } from './access';
import { ADMIN_CODE_REQUIRED } from './view';

const RECENT_CODE_MS = 15 * 60 * 1000;
// Changes that decide who pays what and where, close an owner's stores, or move held money.
const HIGH_IMPACT = ['savePolicy', 'cancelPolicy', 'saveBillingSettings', 'setSuspension', 'decideHeldPayment'];

// High-impact changes need an emailed code from the last 15 minutes, entered in this browser.
export function requireRecentCode(admin: PlatformAdmin, action: unknown): void {
  if (!HIGH_IMPACT.includes(action as string)) return;
  if (Date.now() - admin.codeAt.getTime() > RECENT_CODE_MS) {
    throw new ApiError(403, 'Enter an emailed code to make this change.', ADMIN_CODE_REQUIRED);
  }
}
