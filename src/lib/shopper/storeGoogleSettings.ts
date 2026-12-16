import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { retryUpsert } from '@/lib/db/upsertRetry';
import { googleRedirectUri, platformGoogleCredentials } from './googleConfig';

export const storeGoogleSelect = { clientId: true, secretCiphertext: true } as const;
type StoredGoogle = { clientId: string | null; secretCiphertext: string | null };
type GoogleCredentials = { clientId: string; clientSecret: string };

function encryptionKey() {
  const value = process.env.SHOPPER_GOOGLE_CREDENTIAL_KEY;
  if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return null;
  const key = Buffer.from(value, 'base64');
  return key.toString('base64') === value ? key : null;
}

function encryptSecret(key: Buffer, storeId: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`sorocart/google/v1/${storeId}`));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), ciphertext].map((part) => typeof part === 'string' ? part : part.toString('base64url')).join('.');
}

export function storeGoogleCredentials(storeId: string, settings: StoredGoogle | null | undefined): GoogleCredentials | undefined {
  if (!settings) return platformGoogleCredentials();
  const key = encryptionKey();
  if (!key || !settings.clientId || !settings.secretCiphertext) return;
  const [version, iv, tag, ciphertext] = settings.secretCiphertext.split('.');
  if (version !== 'v1' || !iv || !tag || !ciphertext) return;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(`sorocart/google/v1/${storeId}`));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    const clientSecret = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
    return { clientId: settings.clientId, clientSecret };
  } catch {
    return undefined;
  }
}

// Owner settings. `storeId` is a store the caller has verified the session wallet owns, or null for a wallet
// with no store yet (nothing configured).
export async function readStoreGoogleSettings(storeId: string | null) {
  const store = storeId === null ? null : await prisma.store.findUnique({ where: { id: storeId }, select: { id: true, googleSignIn: { select: storeGoogleSelect } } });
  const configured = Boolean(store?.googleSignIn?.clientId && store.googleSignIn.secretCiphertext);
  return {
    configured,
    enabled: Boolean(store && storeGoogleCredentials(store.id, store.googleSignIn)),
    canConfigure: Boolean(encryptionKey()),
    clientId: store?.googleSignIn?.clientId ?? null,
    redirectUri: googleRedirectUri('shopper'),
  };
}

export async function saveStoreGoogleSettings(storeId: string, input: { clientId?: unknown; clientSecret?: unknown } | null) {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { id: true } });
  if (!store) throw new ApiError(404, 'Save your store before setting up Google sign-in.');
  let data: StoredGoogle = { clientId: null, secretCiphertext: null };
  if (input) {
    const key = encryptionKey();
    if (!key) throw new ApiError(503, 'Google credential storage needs to be configured by the SoroCart administrator.');
    const clientId = typeof input.clientId === 'string' ? input.clientId.trim() : '';
    const clientSecret = typeof input.clientSecret === 'string' ? input.clientSecret.trim() : '';
    if (clientId.length > 255 || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
      throw new ApiError(400, 'Enter the client ID for a Google OAuth web application.');
    }
    if (!clientSecret || clientSecret.length > 512 || /\s/.test(clientSecret)) {
      throw new ApiError(400, 'Enter the Google OAuth client secret.');
    }
    data = { clientId, secretCiphertext: encryptSecret(key, store.id, clientSecret) };
  }
  await retryUpsert(() => prisma.storeGoogleSignIn.upsert({
    where: { storeId: store.id }, create: { storeId: store.id, ...data }, update: data,
  }));
  return readStoreGoogleSettings(store.id);
}
