import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_BODY_BYTES = 2048;
// Stellar public keys are 56 characters; anything far longer is not a key.
const MAX_PUBLIC_KEY_LENGTH = 128;
// NUL and other control characters never belong in a key or an email.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });

// Unknown keys and unpublished stores get the same answer, so a sign-up
// reveals nothing about which stores exist.
const notAvailable = () => NextResponse.json({ error: 'Sign-ups are not available' }, { status: 404 });

const serverError = () => NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });

function readPublicKey(value: unknown): string | null {
  if (typeof value !== 'string' || value === '' || value.length > MAX_PUBLIC_KEY_LENGTH || CONTROL_CHARACTER.test(value)) {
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

export async function POST(request: Request) {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return badRequest('Invalid request');
  }

  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Request too large' }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return badRequest('Invalid request');
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('Invalid request');
  }

  const { publicKey: rawKey, email: rawEmail } = body as Record<string, unknown>;

  const publicKey = readPublicKey(rawKey);
  if (!publicKey) {
    return badRequest('Public key required');
  }

  const email = normalizeEmail(rawEmail);
  if (!email) {
    return badRequest('A valid email is required');
  }

  try {
    const store = await prisma.store.findFirst({
      where: { user: { publicKey } },
      select: { id: true, publishedLayout: true },
    });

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
    console.error('Newsletter persistence error:', error);
    return serverError();
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawKey = searchParams.get('publicKey');

  if (!rawKey) {
    return badRequest('Public key required');
  }

  // A key that could never exist (too long, control characters) counts like an unknown store.
  const publicKey = readPublicKey(rawKey);
  if (!publicKey) {
    return NextResponse.json({ count: 0 });
  }

  try {
    const store = await prisma.store.findFirst({ where: { user: { publicKey } }, select: { id: true } });
    if (!store) {
      return NextResponse.json({ count: 0 });
    }
    const count = await prisma.newsletterSubscription.count({ where: { storeId: store.id } });
    return NextResponse.json({ count });
  } catch {
    return serverError();
  }
}
