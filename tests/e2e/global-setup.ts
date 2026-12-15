import { request as playwrightRequest, type FullConfig } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { signInByEmail } from './helpers/admin';
import { TEST_BILLING_ADDRESS } from './helpers/test-stellar';
import { resolveTestDatabaseUrl } from './helpers/test-db-url';

/**
 * Seeds the run's platform admin by email (an email-only account in the PlatformAdmin table) and signs it in
 * once by emailed code; the session cookies reach the workers through E2E_PLATFORM_ADMIN_COOKIES. Playwright
 * starts the web servers before global setup. Afterwards it removes only that account.
 */
export default async function globalSetup(config: FullConfig): Promise<() => Promise<void>> {
  const email = process.env.E2E_PLATFORM_ADMIN_EMAIL;
  if (!email) throw new Error('E2E_PLATFORM_ADMIN_EMAIL is not set.');
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error('The Playwright baseURL is not set.');
  const prisma = new PrismaClient({ datasources: { db: { url: resolveTestDatabaseUrl() } } });
  try {
    const user = await prisma.user.upsert({ where: { email }, update: {}, create: { email } });
    await prisma.platformAdmin.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, note: 'e2e' } });
    // One settings row for the whole run. The store limit is set here because the env seeds that row only once.
    const settings = { storeLimit: 2, trialDays: 14, graceDays: 7, billingAddress: TEST_BILLING_ADDRESS };
    await prisma.platformBillingSettings.upsert({ where: { id: 'default' }, update: settings, create: { id: 'default', ...settings } });
  } finally {
    await prisma.$disconnect();
  }
  const request = await playwrightRequest.newContext({ baseURL });
  try {
    process.env.E2E_PLATFORM_ADMIN_COOKIES = JSON.stringify(await signInByEmail(request, email, baseURL));
  } finally {
    await request.dispose();
  }
  return async () => {
    const cleanup = new PrismaClient({ datasources: { db: { url: resolveTestDatabaseUrl() } } });
    try {
      // Sessions and the PlatformAdmin row go with the account (onDelete: Cascade).
      await cleanup.ownerEmailCode.deleteMany({ where: { email } });
      await cleanup.user.deleteMany({ where: { email, stores: { none: {} } } });
    } finally {
      await cleanup.$disconnect();
    }
  };
}
