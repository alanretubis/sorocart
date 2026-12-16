// Grants, removes and lists platform admins, by account email.
//   npm run admin:add -- <email> [--note "…"]
//   npm run admin:remove -- <email>
//   npm run admin:list
// A command-line tool only: nothing in the web app imports it. `add` creates an email-only account when no
// account has that email; the admin then signs in at /admin with a code sent to that address.
// Never prints a value that might be a secret key.
import { pathToFileURL } from 'node:url';
import { StrKey } from '@stellar/stellar-sdk';

const USAGE = 'Usage: npm run admin:add -- <email> [--note "…"] | admin:remove -- <email> | admin:list';
const MISSING_DATABASE_URL = 'Set DATABASE_URL to the target database.';
const NOTE_LIMIT = 200;
const ACTOR = 'cli';
const SECRET_KEY_MESSAGE = 'That is a Stellar secret key. Platform admins are added by email; never paste a secret key.';
const INVALID_EMAIL = 'That is not a valid email address.';
const RETRY_MESSAGE = 'Another admin change ran at the same time. Run the command again.';

export function checkEnv(env) {
  return env.DATABASE_URL?.trim() ? null : MISSING_DATABASE_URL;
}

// The same rule as normalizeShopperEmail (src/lib/shopper/shopperEmail.ts), which the app uses for every
// owner email it stores or looks up. tests/scripts/platform-admin.test.mjs checks the two agree.
export function normalizeEmail(input) {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

// Prisma messages can quote the connection string; never print it.
function safeMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"`]+/gi, '[redacted]').trim() || 'Unknown database error.';
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const positional = [];
  let note;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--note') {
      if (i + 1 >= rest.length) return null;
      note = rest[i + 1];
      i += 1;
    } else if (arg.startsWith('--note=')) {
      note = arg.slice('--note='.length);
    } else if (arg.startsWith('--')) {
      return null;
    } else {
      positional.push(arg);
    }
  }
  if (command === 'list') {
    return positional.length === 0 && note === undefined ? { command } : null;
  }
  if (command === 'add' || command === 'remove') {
    if (positional.length !== 1 || (command === 'remove' && note !== undefined)) return null;
    const trimmedNote = note?.trim().slice(0, NOTE_LIMIT);
    return { command, address: positional[0], note: trimmedNote || null };
  }
  return null;
}

// True when any argument contains a Stellar secret key anywhere, even inside other text (an email's local
// part, a note, `--note=`): every 56-character window starting with S in a run of base32 characters is checked.
function containsSecretKey(argv) {
  return argv.some((arg) => {
    for (const [run] of String(arg).toUpperCase().matchAll(/[A-Z2-7]{56,}/g)) {
      for (let i = 0; i + 56 <= run.length; i += 1) {
        if (run[i] === 'S' && StrKey.isValidEd25519SecretSeed(run.slice(i, i + 56))) return true;
      }
    }
    return false;
  });
}

// Free text from the database; drop control characters (newlines, escape sequences) before printing.
function printable(text) {
  return (text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

// The account with this email, or a new email-only account. A concurrent create of the same email loses on
// the unique index; the caller retries and then finds it.
async function accountFor(tx, email) {
  return (await tx.user.findUnique({ where: { email }, select: { id: true } }))
    ?? tx.user.create({ data: { email }, select: { id: true } });
}

async function addAdmin(prisma, email, note, retried = false) {
  try {
    return await prisma.$transaction(async (tx) => {
      const { id: userId } = await accountFor(tx, email);
      if (await tx.platformAdmin.findUnique({ where: { userId } })) return 'exists';
      await tx.platformAdmin.create({ data: { userId, note } });
      await tx.platformAdminAudit.create({
        data: { actor: ACTOR, action: 'platformAdmin.add', targetId: email, reason: note ?? '', details: {} },
      });
      return 'added';
    });
  } catch (error) {
    // A concurrent add of the same email won the race, for the account or for the admin row.
    if (error?.code === 'P2002') return retried ? 'exists' : addAdmin(prisma, email, note, true);
    throw error;
  }
}

async function removeAdmin(prisma, email) {
  // Count and delete in one serializable transaction, so two concurrent removals cannot empty the table.
  return prisma.$transaction(async (tx) => {
    const account = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (!account || !(await tx.platformAdmin.findUnique({ where: { userId: account.id } }))) return 'missing';
    if ((await tx.platformAdmin.count()) <= 1) return 'last';
    await tx.platformAdmin.delete({ where: { userId: account.id } });
    await tx.platformAdminAudit.create({
      data: { actor: ACTOR, action: 'platformAdmin.remove', targetId: email, reason: '', details: {} },
    });
    return 'removed';
  }, { isolationLevel: 'Serializable' });
}

export async function runAdminCommand(argv, { prisma, out }) {
  // Checked before anything else, and never echoed: a secret key pasted anywhere stops the command.
  if (containsSecretKey(argv)) {
    out(SECRET_KEY_MESSAGE);
    return 1;
  }
  const args = parseArgs(argv);
  if (!args) {
    out(USAGE);
    return 2;
  }

  try {
    if (args.command === 'list') {
      const admins = await prisma.platformAdmin.findMany({
        orderBy: { createdAt: 'asc' }, select: { createdAt: true, note: true, user: { select: { email: true } } },
      });
      if (admins.length === 0) {
        out('No platform admins yet.');
        return 0;
      }
      for (const { user, createdAt, note } of admins) {
        const email = printable(user?.email) || '(no email)';
        out(`${email}  ${new Date(createdAt).toISOString().slice(0, 10)}  ${printable(note)}`.trimEnd());
      }
      return 0;
    }

    const email = normalizeEmail(args.address);
    if (!email) {
      out(INVALID_EMAIL);
      return 1;
    }

    if (args.command === 'add') {
      const result = await addAdmin(prisma, email, args.note);
      out(result === 'added' ? `Added platform admin ${email}.` : `${email} is already a platform admin.`);
      return 0;
    }

    const result = await removeAdmin(prisma, email);
    if (result === 'missing') {
      out(`${email} is not a platform admin.`);
      return 1;
    }
    if (result === 'last') {
      out('Refusing to remove the last platform admin.');
      return 1;
    }
    out(`Removed platform admin ${email}.`);
    return 0;
  } catch (error) {
    out(error?.code === 'P2034' ? RETRY_MESSAGE : safeMessage(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envError = checkEnv(process.env);
  if (envError) {
    console.error(envError);
    process.exitCode = 1;
  } else {
    let prisma;
    try {
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient();
      process.exitCode = await runAdminCommand(process.argv.slice(2), { prisma, out: (line) => console.log(line) });
    } catch (error) {
      console.error(safeMessage(error));
      process.exitCode = 1;
    } finally {
      await prisma?.$disconnect().catch(() => {});
    }
  }
}
