import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { APIRequestContext } from '@playwright/test';

export async function authenticate(request: APIRequestContext, keypair: Keypair, baseURL: string) {
  const headers = { Origin: new URL(baseURL).origin };
  const issued = await request.post('/api/auth/challenge', { headers, data: { publicKey: keypair.publicKey() } });
  if (!issued.ok()) throw new Error(`Challenge issue failed (${issued.status()})`);
  const challenge = await issued.json() as { id: string; message: string };
  const digest = createHash('sha256').update('Stellar Signed Message:\n').update(challenge.message).digest();
  const verified = await request.post('/api/auth/verify', { headers, data: { id: challenge.id, signature: Buffer.from(keypair.sign(digest)).toString('base64') } });
  if (!verified.ok()) throw new Error(`Wallet verification failed (${verified.status()})`);
  return (await request.storageState()).cookies;
}
