import { apiRoute, readJson } from '@/lib/auth/http';
import { ownedStoreIfAny, queryStoreId, requireOrigin } from '@/lib/auth/session';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { resolveStoreKey } from '@/lib/stores/queries';
import { enforceLimit } from '@/lib/rateLimit';
import { setLogError } from '@/lib/log';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_BODY_BYTES = 2048;
// Handles are at most 63 characters and wallets 56; anything far longer is neither.
const MAX_STORE_KEY_LENGTH = 128;
// NUL and other control characters never belong in a key or an email.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });

// Unknown keys and unpublished stores get the same answer, so a sign-up
// reveals nothing about which stores exist.
const notAvailable = () => NextResponse.json({ error: 'Sign-ups are not available' }, { status: 404 });

const serverError = () => NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });

function readStoreKey(value: unknown): string | null {
  if (typeof value !== 'string' || value === '' || value.length > MAX_STORE_KEY_LENGTH || CONTROL_CHARACTER.test(value)) {
    return null;
  }
  return value;
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Surrounding whitespace (including a trailing newline) is trimmed; a control character left inside is refused.
  const email = value.trim().toLowerCase();
  if (CONTROL_CHARACTER.test(email) || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

async function post(request: Request) {
  requireOrigin(request);
  await enforceLimit(request, 'newsletter');
  const body = await readJson(request, MAX_BODY_BYTES);

  const { store: rawStore, publicKey: rawKey, email: rawEmail } = body as Record<string, unknown>;

  // `store` is the storefront's handle; the old `publicKey` (a wallet: its first store) still works.
  const storeKey = readStoreKey(rawStore ?? rawKey);
  if (!storeKey) {
    return badRequest('Store required');
  }

  const email = normalizeEmail(rawEmail);
  if (!email) {
    return badRequest('A valid email is required');
  }

  try {
    const ref = await resolveStoreKey(storeKey);
    const store = ref
      ? await prisma.store.findUnique({ where: { id: ref.id }, select: { id: true, publishedLayout: true } })
      : null;

    if (!store || store.publishedLayout === null) {
      return notAvailable();
    }

    // Upsert on the (store, email) pair: a repeat sign-up is a success, never
    // an error, so the response doesn't reveal who is already subscribed.
    await prisma.newsletterSubscription.upsert({
      where: { storeId_email: { storeId: store.id, email } },
      update: {},
      create: { storeId: store.id, email },
    });

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    setLogError(error);
    return serverError();
  }
}

async function get(request: Request) {
  const { storeId } = await ownedStoreIfAny(request, queryStoreId(request));
  if (storeId === null) return NextResponse.json({ count: 0 });

  try {
    const count = await prisma.newsletterSubscription.count({ where: { storeId } });
    return NextResponse.json({ count });
  } catch (error) {
    setLogError(error);
    return serverError();
  }
}

export const GET = apiRoute(get);

export const POST = apiRoute(post);
