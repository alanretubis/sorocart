// Grants, removes and lists platform admins (existing Stellar wallets, by public address).
//   npm run admin:add -- G… [--note "…"]
//   npm run admin:remove -- G…
//   npm run admin:list
// Never creates keys and never prints a value that might be a secret key.
import { pathToFileURL } from 'node:url';
import { StrKey } from '@stellar/stellar-sdk';

const USAGE = 'Usage: npm run admin:add -- G… [--note "…"] | admin:remove -- G… | admin:list';
const MISSING_DATABASE_URL = 'Set DATABASE_URL to the target database.';
const NOTE_LIMIT = 200;
const ACTOR = 'cli';
const SECRET_KEY_MESSAGE = "That is a secret key. Use the wallet's public address (G…).";
const RETRY_MESSAGE = 'Another admin change ran at the same time. Run the command again.';

export function checkEnv(env) {
  return env.DATABASE_URL?.trim() ? null : MISSING_DATABASE_URL;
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
    return { command, address: positional[0], rawNote: note, note: trimmedNote || null };
  }
  return null;
}

// Returns the normalised public address, or the message to print. The message never includes the input.
function normaliseAddress(input) {
  const value = input.trim().toUpperCase();
  if (StrKey.isValidEd25519PublicKey(value)) return { wallet: value };
  if (StrKey.isValidEd25519SecretSeed(value)) {
    return { error: SECRET_KEY_MESSAGE };
  }
  return { error: 'That is not a Stellar public address (G…).' };
}

// True when any whitespace-separated token of the text is a Stellar secret key.
function containsSecretKey(text) {
  return text.split(/\s+/).some((token) => token && StrKey.isValidEd25519SecretSeed(token.toUpperCase()));
}

// Notes are free text; drop control characters (newlines, escape sequences) before printing.
function printableNote(note) {
  return (note ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

async function addAdmin(prisma, wallet, note) {
  try {
    return await prisma.$transaction(async (tx) => {
      if (await tx.platformAdmin.findUnique({ where: { wallet } })) return 'exists';
      await tx.platformAdmin.create({ data: { wallet, note } });
      await tx.platformAdminAudit.create({
        data: { actor: ACTOR, action: 'platformAdmin.add', targetId: wallet, reason: note ?? '', details: {} },
      });
      return 'added';
    });
  } catch (error) {
    // A concurrent add of the same wallet won the race.
    if (error?.code === 'P2002') return 'exists';
    throw error;
  }
}

async function removeAdmin(prisma, wallet) {
  // Count and delete in one serializable transaction, so two concurrent removals cannot empty the table.
  return prisma.$transaction(async (tx) => {
    if (!(await tx.platformAdmin.findUnique({ where: { wallet } }))) return 'missing';
    if ((await tx.platformAdmin.count()) <= 1) return 'last';
    await tx.platformAdmin.delete({ where: { wallet } });
    await tx.platformAdminAudit.create({
      data: { actor: ACTOR, action: 'platformAdmin.remove', targetId: wallet, reason: '', details: {} },
    });
    return 'removed';
  }, { isolationLevel: 'Serializable' });
}

export async function runAdminCommand(argv, { prisma, out }) {
  const args = parseArgs(argv);
  if (!args) {
    out(USAGE);
    return 2;
  }

  try {
    if (args.command === 'list') {
      const admins = await prisma.platformAdmin.findMany({ orderBy: { createdAt: 'asc' } });
      if (admins.length === 0) {
        out('No platform admins yet.');
        return 0;
      }
      for (const { wallet, createdAt, note } of admins) {
        out(`${wallet}  ${new Date(createdAt).toISOString().slice(0, 10)}  ${printableNote(note)}`.trimEnd());
      }
      return 0;
    }

    const { wallet, error } = normaliseAddress(args.address);
    if (error) {
      out(error);
      return 1;
    }

    if (args.command === 'add') {
      // Check the full note, before the 200-character cap, and never echo it.
      if (args.rawNote !== undefined && containsSecretKey(args.rawNote)) {
        out(SECRET_KEY_MESSAGE);
        return 1;
      }
      const result = await addAdmin(prisma, wallet, args.note);
      out(result === 'added' ? `Added platform admin ${wallet}.` : `${wallet} is already a platform admin.`);
      return 0;
    }

    const result = await removeAdmin(prisma, wallet);
    if (result === 'missing') {
      out(`${wallet} is not a platform admin.`);
      return 1;
    }
    if (result === 'last') {
      out('Refusing to remove the last platform admin.');
      return 1;
    }
    out(`Removed platform admin ${wallet}.`);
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
