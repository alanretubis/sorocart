import { PrismaClient } from '@prisma/client';
import { Keypair } from '@stellar/stellar-sdk';
import { resolveTestDatabaseUrl } from './helpers/test-db-url';

/**
 * Seeds the run's platform admin through the PlatformAdmin table and removes only that row afterwards. Also sets the
 * store limit to 2 (and the first-store setting to FREE) in the billing settings row: the env only seeds that row once, so the persistent test database
 * keeps whatever limit it was given first.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const secret = process.env.E2E_PLATFORM_ADMIN_KEY;
  if (!secret) throw new Error('E2E_PLATFORM_ADMIN_KEY is not set.');
  const wallet = Keypair.fromSecret(secret).publicKey();
  const prisma = new PrismaClient({ datasources: { db: { url: resolveTestDatabaseUrl() } } });
  try {
    await prisma.platformAdmin.upsert({ where: { wallet }, update: {}, create: { wallet, note: 'e2e' } });
    await prisma.platformBillingSettings.upsert({
      // The free first-store setting too, so a run killed inside withFirstStoreTrial cannot leave TRIAL for the next.
      where: { id: 'default' }, update: { storeLimit: 2, firstStore: 'FREE' }, create: { id: 'default', storeLimit: 2, firstStore: 'FREE' },
    });
  } finally {
    await prisma.$disconnect();
  }
  return async () => {
    const cleanup = new PrismaClient({ datasources: { db: { url: resolveTestDatabaseUrl() } } });
    try {
      await cleanup.platformAdmin.deleteMany({ where: { wallet } });
    } finally {
      await cleanup.$disconnect();
    }
  };
}
