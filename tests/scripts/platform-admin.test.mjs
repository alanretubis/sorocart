import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { checkEnv, normalizeEmail, runAdminCommand } from '../../scripts/platform-admin.mjs';

const USAGE = 'Usage: npm run admin:add -- <email> [--note "…"] | admin:remove -- <email> | admin:list';
const SECRET_MESSAGE = 'That is a Stellar secret key. Platform admins are added by email; never paste a secret key.';
const INVALID_EMAIL = 'That is not a valid email address.';

// An in-memory stand-in for the Prisma calls the command makes: accounts (User) by email, PlatformAdmin by userId.
function fakePrisma({ users = [], admins = [] } = {}) {
  const db = {
    users: users.map((row) => ({ id: row.id ?? randomUUID(), ...row })),
    admins: admins.map((row) => ({ note: null, createdAt: new Date(), ...row })),
    audits: [],
    transactions: [],
  };
  const userById = (id) => db.users.find((row) => row.id === id);
  Object.assign(db, {
    user: {
      findUnique: async ({ where }) => db.users.find((row) => row.email === where.email) ?? null,
      create: async ({ data }) => {
        if (db.users.some((row) => row.email === data.email)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const row = { id: randomUUID(), ...data };
        db.users.push(row);
        return row;
      },
    },
    platformAdmin: {
      findUnique: async ({ where }) => db.admins.find((row) => row.userId === where.userId) ?? null,
      findMany: async () => [...db.admins].sort((a, b) => a.createdAt - b.createdAt)
        .map((row) => ({ ...row, user: { email: userById(row.userId)?.email ?? null } })),
      count: async () => db.admins.length,
      create: async ({ data }) => {
        if (db.admins.some((row) => row.userId === data.userId)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const row = { createdAt: new Date(), note: null, ...data };
        db.admins.push(row);
        return row;
      },
      delete: async ({ where }) => {
        const index = db.admins.findIndex((row) => row.userId === where.userId);
        if (index === -1) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        return db.admins.splice(index, 1)[0];
      },
    },
    platformAdminAudit: {
      create: async ({ data }) => {
        db.audits.push(data);
        return data;
      },
    },
    $transaction: async (fn, opts) => {
      db.transactions.push(opts);
      return fn(db);
    },
  });
  return db;
}

async function run(argv, prisma) {
  const lines = [];
  const code = await runAdminCommand(argv, { prisma, out: (line) => lines.push(line) });
  return { code, lines };
}

const email = () => `admin-${randomUUID().slice(0, 8)}@example.com`;
// Two admins already in place, so removal is not refused as the last one.
function withAdmins(...emails) {
  const users = emails.map((address, index) => ({ id: `u${index}`, email: address }));
  const admins = users.map((user, index) => ({ userId: user.id, createdAt: new Date(Date.UTC(2026, 0, index + 1)) }));
  return fakePrisma({ users, admins });
}

test('normalizeEmail follows normalizeShopperEmail (src/lib/shopper/shopperEmail.ts) exactly', async () => {
  const { normalizeShopperEmail } = await import('../../src/lib/shopper/shopperEmail.ts');
  const samples = [
    'Owner@Example.com ', 'owner@example.com', '  MIXED.Case+tag@Sub.Example.ORG\t', 'no-at-sign', 'a@b', 'a@b.c',
    'two@@example.com', 'space in@example.com', '', '   ', `${'x'.repeat(243)}@example.com`, `${'x'.repeat(242)}@example.com`,
    'tab\t@example.com', 'ünï@exämple.com', 42, null, undefined,
  ];
  for (const sample of samples) assert.equal(normalizeEmail(sample), normalizeShopperEmail(sample), JSON.stringify(sample));
});

test('add creates the account when missing, stores the admin and writes an audit row', async () => {
  const prisma = fakePrisma();
  const { code, lines } = await run(['add', 'Owner@Example.com ', '--note', 'Ops lead'], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, ['Added platform admin owner@example.com.']);
  assert.equal(prisma.users.length, 1);
  assert.equal(prisma.users[0].email, 'owner@example.com');
  assert.equal(prisma.admins.length, 1);
  assert.equal(prisma.admins[0].userId, prisma.users[0].id);
  assert.equal(prisma.admins[0].note, 'Ops lead');
  assert.equal(prisma.audits.length, 1);
  assert.equal(prisma.audits[0].actor, 'cli');
  assert.equal(prisma.audits[0].action, 'platformAdmin.add');
  assert.equal(prisma.audits[0].targetId, 'owner@example.com');
  assert.equal(prisma.audits[0].reason, 'Ops lead');
});

test('add uses the existing account with that email', async () => {
  const prisma = fakePrisma({ users: [{ id: 'existing', email: 'owner@example.com', publicKey: 'GEXISTING' }] });
  const { code } = await run(['add', 'owner@example.com'], prisma);
  assert.equal(code, 0);
  assert.equal(prisma.users.length, 1);
  assert.equal(prisma.admins[0].userId, 'existing');
});

test('"Owner@Example.com " and "owner@example.com" are one admin', async () => {
  const prisma = fakePrisma();
  await run(['add', 'Owner@Example.com '], prisma);
  const { code, lines } = await run(['add', 'owner@example.com'], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, ['owner@example.com is already a platform admin.']);
  assert.equal(prisma.users.length, 1);
  assert.equal(prisma.admins.length, 1);
  assert.equal(prisma.audits.length, 1);
});

test('add caps the note at 200 characters', async () => {
  const prisma = fakePrisma();
  const { code } = await run(['add', email(), '--note', 'x'.repeat(250)], prisma);
  assert.equal(code, 0);
  assert.equal(prisma.admins[0].note.length, 200);
});

test('add refuses an invalid email without a stack trace', async () => {
  for (const input of ['not-an-email', 'a@b', 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA']) {
    const prisma = fakePrisma();
    const { code, lines } = await run(['add', input], prisma);
    assert.equal(code, 1);
    assert.deepEqual(lines, [INVALID_EMAIL]);
    assert.ok(lines.every((line) => !/\n\s+at /.test(line)));
    assert.equal(prisma.users.length, 0);
    assert.equal(prisma.admins.length, 0);
    assert.equal(prisma.audits.length, 0);
  }
});

test('a secret key anywhere in the arguments is refused and never echoed', async () => {
  const secret = Keypair.random().secret();
  const cases = [
    ['add', secret],
    ['add', secret.toLowerCase()],
    ['add', email(), '--note', secret],
    ['add', email(), '--note', `my key ${secret.toLowerCase()} oops`],
    ['add', email(), `--note=${secret}`],
    ['remove', secret],
    ['list', secret],
    [secret],
    ['add', email(), secret],
    ['add', `${secret}@example.com`],
    ['add', `${secret.toLowerCase()}@example.com`],
    ['remove', `x${secret}@example.com`],
    ['add', email(), '--note', `key:${secret}.`],
    ['add', email(), '--note', `AAAA${secret}BBBB`],
  ];
  for (const argv of cases) {
    const prisma = withAdmins(email(), email());
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 1, `argv ${JSON.stringify(argv)}`);
    assert.deepEqual(lines, [SECRET_MESSAGE]);
    const written = JSON.stringify([lines, prisma.users, prisma.admins, prisma.audits]).toUpperCase();
    assert.ok(!written.includes(secret));
    assert.equal(prisma.admins.length, 2);
    assert.equal(prisma.audits.length, 0);
    assert.equal(prisma.transactions.length, 0);
  }
});

test('a long base32 run without a valid secret key is not refused', async () => {
  const prisma = fakePrisma();
  const { code, lines } = await run(['add', `${'S'.repeat(60)}@example.com`], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, [`Added platform admin ${'s'.repeat(60)}@example.com.`]);
});

test('remove by email deletes the admin row, keeps the account, and audits', async () => {
  const keep = email();
  const prisma = withAdmins(keep, 'owner@example.com');
  const { code, lines } = await run(['remove', ' OWNER@example.com'], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, ['Removed platform admin owner@example.com.']);
  assert.deepEqual(prisma.admins.map((row) => row.userId), ['u0']);
  assert.equal(prisma.users.length, 2);
  assert.equal(prisma.audits.length, 1);
  assert.equal(prisma.audits[0].actor, 'cli');
  assert.equal(prisma.audits[0].action, 'platformAdmin.remove');
  assert.equal(prisma.audits[0].targetId, 'owner@example.com');
});

test('remove refuses the last admin', async () => {
  const prisma = withAdmins('owner@example.com');
  const { code, lines } = await run(['remove', 'owner@example.com'], prisma);
  assert.equal(code, 1);
  assert.deepEqual(lines, ['Refusing to remove the last platform admin.']);
  assert.equal(prisma.admins.length, 1);
  assert.equal(prisma.audits.length, 0);
});

test('remove runs in a serializable transaction', async () => {
  const prisma = withAdmins(email(), 'owner@example.com');
  await run(['remove', 'owner@example.com'], prisma);
  assert.equal(prisma.transactions.length, 1);
  assert.equal(prisma.transactions[0]?.isolationLevel, 'Serializable');
});

test('remove of an email that is not an admin, with or without an account', async () => {
  const prisma = withAdmins(email(), email());
  prisma.users.push({ id: 'plain', email: 'plain@example.com' });
  for (const address of ['plain@example.com', 'nobody@example.com']) {
    const { code, lines } = await run(['remove', address], prisma);
    assert.equal(code, 1);
    assert.deepEqual(lines, [`${address} is not a platform admin.`]);
  }
  assert.equal(prisma.admins.length, 2);
  assert.equal(prisma.audits.length, 0);
});

test('remove refuses an invalid email', async () => {
  const prisma = withAdmins(email(), email());
  const { code, lines } = await run(['remove', 'nope'], prisma);
  assert.equal(code, 1);
  assert.deepEqual(lines, [INVALID_EMAIL]);
});

test('list prints email, added date and note', async () => {
  const prisma = fakePrisma({
    users: [{ id: 'a', email: 'second@example.com' }, { id: 'b', email: 'first@example.com' }],
    admins: [
      { userId: 'a', createdAt: new Date('2026-03-05T10:00:00Z') },
      { userId: 'b', createdAt: new Date('2026-01-02T10:00:00Z'), note: 'Founder' },
    ],
  });
  const { code, lines } = await run(['list'], prisma);
  assert.equal(code, 0);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^first@example\.com\s+2026-01-02\s+Founder$/);
  assert.match(lines[1], /^second@example\.com\s+2026-03-05$/);
});

test('list says when there are no admins', async () => {
  const { code, lines } = await run(['list'], fakePrisma());
  assert.equal(code, 0);
  assert.deepEqual(lines, ['No platform admins yet.']);
});

test('usage', async () => {
  for (const argv of [[], ['promote'], ['add'], ['remove']]) {
    const prisma = fakePrisma();
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 2, `argv ${JSON.stringify(argv)}`);
    assert.deepEqual(lines, [USAGE]);
  }
});

test('database errors print only the message, without connection strings', async () => {
  const prisma = fakePrisma();
  prisma.platformAdmin.findMany = async () => {
    throw new Error("Can't reach database server at postgresql://user:hunter2@db:5432/sorocart");
  };
  const { code, lines } = await run(['list'], prisma);
  assert.equal(code, 1);
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('hunter2'));
  assert.ok(!lines[0].includes('postgresql://'));
  assert.match(lines[0], /Can't reach database server/);
});

test('missing DATABASE_URL', () => {
  assert.equal(checkEnv({}), 'Set DATABASE_URL to the target database.');
  assert.equal(checkEnv({ DATABASE_URL: '  ' }), 'Set DATABASE_URL to the target database.');
  assert.equal(checkEnv({ DATABASE_URL: 'postgresql://localhost/db' }), null);
});

test('a serialization conflict asks the operator to retry', async () => {
  for (const argv of [['remove', email()], ['add', email()]]) {
    const prisma = withAdmins(email(), email());
    prisma.$transaction = async () => {
      throw Object.assign(new Error('Transaction failed due to a write conflict or a deadlock.'), { code: 'P2034' });
    };
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 1);
    assert.deepEqual(lines, ['Another admin change ran at the same time. Run the command again.']);
  }
});

test('a concurrent add of the same email reports it as already an admin', async () => {
  const prisma = fakePrisma();
  const realCreate = prisma.platformAdmin.create;
  prisma.platformAdmin.create = async (args) => {
    await realCreate(args);
    throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
  };
  const { code, lines } = await run(['add', 'owner@example.com'], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, ['owner@example.com is already a platform admin.']);
});

test('usage for malformed arguments writes nothing', async () => {
  const address = email();
  const cases = [
    ['add', address, '--note'],
    ['add', address, email()],
    ['add', address, '--force'],
    ['list', 'extra'],
    ['remove', address, '--note', 'x'],
  ];
  for (const argv of cases) {
    const prisma = withAdmins(address, email());
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 2, `argv ${JSON.stringify(argv)}`);
    assert.deepEqual(lines, [USAGE]);
    assert.equal(prisma.admins.length, 2);
    assert.equal(prisma.audits.length, 0);
    assert.equal(prisma.transactions.length, 0);
  }
});

test('list strips control characters from notes', async () => {
  const prisma = fakePrisma({
    users: [{ id: 'a', email: 'owner@example.com' }],
    admins: [{ userId: 'a', createdAt: new Date('2026-01-02T10:00:00Z'), note: 'line one\nFAKE ROW\r\u001b[31mred\u0007\u009b' }],
  });
  const { code, lines } = await run(['list'], prisma);
  assert.equal(code, 0);
  assert.equal(lines.length, 1);
  assert.ok(!/[\u0000-\u001f\u007f-\u009f]/.test(lines[0]));
  assert.match(lines[0], /^owner@example\.com\s+2026-01-02\s+line one FAKE ROW/);
});
