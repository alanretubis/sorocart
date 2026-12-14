import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair } from '@stellar/stellar-sdk';
import { checkEnv, runAdminCommand } from '../../scripts/platform-admin.mjs';

function fakePrisma(initial = []) {
  const admins = initial.map((row) => ({ note: null, ...row }));
  const audits = [];
  const transactions = [];
  const db = {
    admins,
    audits,
    transactions,
    platformAdmin: {
      findUnique: async ({ where }) => admins.find((row) => row.wallet === where.wallet) ?? null,
      findMany: async () => [...admins].sort((a, b) => a.createdAt - b.createdAt),
      count: async () => admins.length,
      create: async ({ data }) => {
        if (admins.some((row) => row.wallet === data.wallet)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const row = { createdAt: new Date(), note: null, ...data };
        admins.push(row);
        return row;
      },
      delete: async ({ where }) => {
        const index = admins.findIndex((row) => row.wallet === where.wallet);
        if (index === -1) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        return admins.splice(index, 1)[0];
      },
    },
    platformAdminAudit: {
      create: async ({ data }) => {
        audits.push(data);
        return data;
      },
    },
    $transaction: async (fn, opts) => {
      transactions.push(opts);
      return fn(db);
    },
  };
  return db;
}

async function run(argv, prisma) {
  const lines = [];
  const code = await runAdminCommand(argv, { prisma, out: (line) => lines.push(line) });
  return { code, lines };
}

const wallet = () => Keypair.random().publicKey();

test('add stores a valid address and writes an audit row', async () => {
  const prisma = fakePrisma();
  const address = wallet();
  const { code, lines } = await run(['add', address, '--note', 'Ops lead'], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, [`Added platform admin ${address}.`]);
  assert.equal(prisma.admins.length, 1);
  assert.equal(prisma.admins[0].wallet, address);
  assert.equal(prisma.admins[0].note, 'Ops lead');
  assert.equal(prisma.audits.length, 1);
  assert.equal(prisma.audits[0].actor, 'cli');
  assert.equal(prisma.audits[0].action, 'platformAdmin.add');
  assert.equal(prisma.audits[0].targetId, address);
  assert.equal(prisma.audits[0].reason, 'Ops lead');
});

test('add caps the note at 200 characters', async () => {
  const prisma = fakePrisma();
  const { code } = await run(['add', wallet(), '--note', 'x'.repeat(250)], prisma);
  assert.equal(code, 0);
  assert.equal(prisma.admins[0].note.length, 200);
});

test('add trims and upper-cases the address', async () => {
  const prisma = fakePrisma();
  const address = wallet();
  const { code, lines } = await run(['add', `  ${address.toLowerCase()} `], prisma);
  assert.equal(code, 0);
  assert.equal(prisma.admins[0].wallet, address);
  assert.deepEqual(lines, [`Added platform admin ${address}.`]);
});

test('add twice changes nothing', async () => {
  const prisma = fakePrisma();
  const address = wallet();
  await run(['add', address], prisma);
  const { code, lines } = await run(['add', address], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, [`${address} is already a platform admin.`]);
  assert.equal(prisma.admins.length, 1);
  assert.equal(prisma.audits.length, 1);
});

test('add refuses an invalid address', async () => {
  const prisma = fakePrisma();
  const { code, lines } = await run(['add', 'GNOTANADDRESS'], prisma);
  assert.equal(code, 1);
  assert.deepEqual(lines, ['That is not a Stellar public address (G…).']);
  assert.equal(prisma.admins.length, 0);
  assert.equal(prisma.audits.length, 0);
});

test('add refuses a secret key without echoing it', async () => {
  const prisma = fakePrisma();
  const secret = Keypair.random().secret();
  const { code, lines } = await run(['add', secret], prisma);
  assert.equal(code, 1);
  assert.deepEqual(lines, ["That is a secret key. Use the wallet's public address (G…)."]);
  assert.ok(lines.every((line) => !line.includes(secret) && !line.toLowerCase().includes(secret.toLowerCase())));
  assert.equal(prisma.admins.length, 0);
  assert.equal(prisma.audits.length, 0);
});

test('remove deletes and audits', async () => {
  const keep = wallet();
  const address = wallet();
  const prisma = fakePrisma([
    { wallet: keep, createdAt: new Date('2026-01-01') },
    { wallet: address, createdAt: new Date('2026-02-01') },
  ]);
  const { code, lines } = await run(['remove', address], prisma);
  assert.equal(code, 0);
  assert.deepEqual(lines, [`Removed platform admin ${address}.`]);
  assert.deepEqual(prisma.admins.map((row) => row.wallet), [keep]);
  assert.equal(prisma.audits.length, 1);
  assert.equal(prisma.audits[0].actor, 'cli');
  assert.equal(prisma.audits[0].action, 'platformAdmin.remove');
  assert.equal(prisma.audits[0].targetId, address);
});

test('remove refuses the last admin', async () => {
  const address = wallet();
  const prisma = fakePrisma([{ wallet: address, createdAt: new Date() }]);
  const { code, lines } = await run(['remove', address], prisma);
  assert.equal(code, 1);
  assert.deepEqual(lines, ['Refusing to remove the last platform admin.']);
  assert.equal(prisma.admins.length, 1);
  assert.equal(prisma.audits.length, 0);
});

test('remove runs in a serializable transaction', async () => {
  const address = wallet();
  const prisma = fakePrisma([
    { wallet: wallet(), createdAt: new Date() },
    { wallet: address, createdAt: new Date() },
  ]);
  await run(['remove', address], prisma);
  assert.equal(prisma.transactions.length, 1);
  assert.equal(prisma.transactions[0]?.isolationLevel, 'Serializable');
});

test('remove of an unknown wallet', async () => {
  const address = wallet();
  const prisma = fakePrisma([
    { wallet: wallet(), createdAt: new Date() },
    { wallet: wallet(), createdAt: new Date() },
  ]);
  const { code, lines } = await run(['remove', address], prisma);
  assert.equal(code, 1);
  assert.deepEqual(lines, [`${address} is not a platform admin.`]);
  assert.equal(prisma.admins.length, 2);
  assert.equal(prisma.audits.length, 0);
});

test('list prints wallet, added date and note', async () => {
  const first = wallet();
  const second = wallet();
  const prisma = fakePrisma([
    { wallet: second, createdAt: new Date('2026-03-05T10:00:00Z') },
    { wallet: first, createdAt: new Date('2026-01-02T10:00:00Z'), note: 'Founder' },
  ]);
  const { code, lines } = await run(['list'], prisma);
  assert.equal(code, 0);
  assert.equal(lines.length, 2);
  assert.match(lines[0], new RegExp(`^${first}\\s+2026-01-02\\s+Founder$`));
  assert.match(lines[1], new RegExp(`^${second}\\s+2026-03-05$`));
});

test('list says when there are no admins', async () => {
  const { code, lines } = await run(['list'], fakePrisma());
  assert.equal(code, 0);
  assert.deepEqual(lines, ['No platform admins yet.']);
});

test('usage', async () => {
  const usage = 'Usage: npm run admin:add -- G… [--note "…"] | admin:remove -- G… | admin:list';
  for (const argv of [[], ['promote'], ['add'], ['remove']]) {
    const prisma = fakePrisma();
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 2, `argv ${JSON.stringify(argv)}`);
    assert.deepEqual(lines, [usage]);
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

test('add refuses a secret key in the note without echoing it', async () => {
  const secret = Keypair.random().secret();
  for (const note of [secret, `my key ${secret.toLowerCase()} oops`]) {
    const prisma = fakePrisma();
    const { code, lines } = await run(['add', wallet(), '--note', note], prisma);
    assert.equal(code, 1);
    assert.deepEqual(lines, ["That is a secret key. Use the wallet's public address (G…)."]);
    assert.equal(prisma.admins.length, 0);
    assert.equal(prisma.audits.length, 0);
    const written = JSON.stringify([lines, prisma.admins, prisma.audits]).toUpperCase();
    assert.ok(!written.includes(secret));
  }
});

test('a serialization conflict asks the operator to retry', async () => {
  for (const argv of [['remove', wallet()], ['add', wallet()]]) {
    const prisma = fakePrisma([{ wallet: wallet(), createdAt: new Date() }, { wallet: wallet(), createdAt: new Date() }]);
    prisma.$transaction = async () => {
      throw Object.assign(new Error('Transaction failed due to a write conflict or a deadlock.'), { code: 'P2034' });
    };
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 1);
    assert.deepEqual(lines, ['Another admin change ran at the same time. Run the command again.']);
  }
});

test('usage for malformed arguments writes nothing', async () => {
  const usage = 'Usage: npm run admin:add -- G… [--note "…"] | admin:remove -- G… | admin:list';
  const address = wallet();
  const cases = [
    ['add', address, '--note'],
    ['add', address, wallet()],
    ['add', address, '--force'],
    ['list', 'extra'],
    ['remove', address, '--note', 'x'],
  ];
  for (const argv of cases) {
    const prisma = fakePrisma([{ wallet: address, createdAt: new Date() }, { wallet: wallet(), createdAt: new Date() }]);
    const { code, lines } = await run(argv, prisma);
    assert.equal(code, 2, `argv ${JSON.stringify(argv)}`);
    assert.deepEqual(lines, [usage]);
    assert.equal(prisma.admins.length, 2);
    assert.equal(prisma.audits.length, 0);
    assert.equal(prisma.transactions.length, 0);
  }
});

test('list strips control characters from notes', async () => {
  const address = wallet();
  const prisma = fakePrisma([
    { wallet: address, createdAt: new Date('2026-01-02T10:00:00Z'), note: 'line one\nFAKE ROW\r\u001b[31mred\u0007\u009b' },
  ]);
  const { code, lines } = await run(['list'], prisma);
  assert.equal(code, 0);
  assert.equal(lines.length, 1);
  assert.ok(!/[\u0000-\u001f\u007f-\u009f]/.test(lines[0]));
  assert.match(lines[0], /line one FAKE ROW/);
});
