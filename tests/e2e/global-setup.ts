import { PrismaClient } from '@prisma/client';
import { Keypair } from '@stellar/stellar-sdk';
import { resolveTestDatabaseUrl } from './helpers/test-db-url';

/** Seeds the run's platform admin through the PlatformAdmin table and removes only that row afterwards. */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const secret = process.env.E2E_PLATFORM_ADMIN_KEY;
  if (!secret) throw new Error('E2E_PLATFORM_ADMIN_KEY is not set.');
  const wallet = Keypair.fromSecret(secret).publicKey();
  const prisma = new PrismaClient({ datasources: { db: { url: resolveTestDatabaseUrl() } } });
  try {
    await prisma.platformAdmin.upsert({ where: { wallet }, update: {}, create: { wallet, note: 'e2e' } });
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
