// A stand-in for the parts of Horizon that payment checking reads, for browser tests only.
// It is started by playwright.config.ts and reached only through the environment-configured Horizon URL,
// which the app honours on a loopback origin. State is kept per receiving address (see fakeHorizon.ts).
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';

const PORT = 3102;
const PASSPHRASE = 'Test SDF Network ; September 2015';
const accounts = new Map(); // address -> { exists, usdcIssuer, balance, sequence }
const payments = new Map(); // address -> payment[] in the order they were added
const transactions = new Map(); // hash -> { tx, records } for transactions submitted here
const failing = new Set(); // addresses or transaction hashes whose lookups answer 500
const slowSubmit = new Set(); // source addresses whose submissions time out (504)
let ledger = 100;

const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
// The browser calls this server directly (Pay with Freighter), so every answer allows any origin.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', ...CORS }); res.end(JSON.stringify(body)); };
const account = (address) => {
  if (!accounts.has(address)) accounts.set(address, { exists: true });
  const a = accounts.get(address);
  a.balance ??= '100.0000000';
  a.sequence ??= 100n;
  return a;
};
const refuse = (res, operations, transaction = 'tx_failed') => send(res, 400, {
  type: 'https://stellar.org/horizon-errors/transaction_failed', title: 'Transaction Failed', status: 400,
  extras: { result_codes: { transaction, ...(operations ? { operations } : {}) } },
});

// Accepts a signed transaction the way Horizon would, for the checks the app relies on, and records its
// payments so the app can find them by address or by hash.
function submit(res, form) {
  let tx;
  try { tx = TransactionBuilder.fromXDR(new URLSearchParams(form).get('tx') ?? '', PASSPHRASE); } catch { return send(res, 400, { title: 'Transaction Malformed', status: 400 }); }
  if (tx.innerTransaction) return refuse(res, null, 'tx_not_supported');
  if (slowSubmit.has(tx.source)) return send(res, 504, { title: 'Timeout', status: 504 });
  const source = account(tx.source);
  if (!source.exists) return refuse(res, null, 'tx_no_source_account');
  const signedBySource = tx.signatures.some((s) => { try { return Keypair.fromPublicKey(tx.source).verify(tx.hash(), typeof s.signature === 'function' ? s.signature() : s.signature); } catch { return false; } });
  if (!signedBySource) return refuse(res, null, 'tx_bad_auth');
  if (BigInt(tx.sequence) !== source.sequence + 1n) return refuse(res, null, 'tx_bad_seq');
  const codes = tx.operations.map((op) => {
    if (op.type !== 'payment') return 'op_not_supported';
    const dest = account(op.destination);
    const native = op.asset.isNative();
    if (!dest.exists) return 'op_no_destination';
    if (!native && (source.usdcIssuer !== op.asset.getIssuer() || dest.usdcIssuer !== op.asset.getIssuer() || op.asset.getCode() !== 'USDC')) return 'op_no_trust';
    if (Number(op.amount) + (native ? Number(tx.fee) / 1e7 : 0) > Number(source.balance)) return 'op_underfunded';
    return 'op_success';
  });
  if (codes.some((c) => c !== 'op_success')) return refuse(res, codes);
  source.sequence += 1n;
  const hash = Buffer.from(tx.hash()).toString('hex');
  const memo = tx.memo.type === 'text' ? Buffer.from(tx.memo.value).toString('utf8') : null;
  const createdAt = new Date().toISOString();
  const txLedger = ++ledger;
  const records = tx.operations.map((op, i) => {
    const p = { from: op.source ?? tx.source, to: op.destination, amount: op.amount, asset: op.asset.isNative() ? 'native' : { code: op.asset.getCode(), issuer: op.asset.getIssuer() }, memo, memoType: memo ? 'text' : 'none', hash, createdAt, operationId: String(BigInt(txLedger) * 4294967296n + BigInt(i + 1)) };
    const list = payments.get(p.to) ?? [];
    list.push(p);
    payments.set(p.to, list);
    return record(p, list.length);
  });
  transactions.set(hash, { tx: { id: hash, hash, successful: true, ledger: txLedger, operation_count: records.length, created_at: createdAt, source_account: tx.source, memo_type: memo ? 'text' : 'none', ...(memo ? { memo } : {}) }, records });
  return send(res, 200, { hash, successful: true, ledger: 1 });
}

function record(p, index) {
  const created = p.createdAt ?? new Date().toISOString();
  const asset = p.asset ?? 'native';
  const memoType = p.memoType ?? (p.memo ? 'text' : 'none');
  const hash = p.hash ?? randomBytes(32).toString('hex');
  const successful = p.successful !== false;
  return {
    id: p.operationId ?? String(index), paging_token: String(index), type: p.type ?? 'payment', created_at: created,
    from: p.from ?? p.to, source_account: p.from ?? p.to,
    transaction_hash: hash, transaction_successful: successful, to: p.to, amount: p.amount,
    ...(asset === 'native' ? { asset_type: 'native' } : { asset_type: asset.code.length > 4 ? 'credit_alphanum12' : 'credit_alphanum4', asset_code: asset.code, asset_issuer: asset.issuer }),
    transaction: { hash, successful, created_at: created, memo_type: memoType, ...(memoType !== 'none' && p.memo != null ? { memo: p.memo } : {}) },
  };
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    if (path === '/__health') return send(res, 200, { ok: true });
    if (path === '/' && req.method === 'GET') return send(res, 200, { network_passphrase: PASSPHRASE });
    if (req.method === 'POST' && path === '/transactions') return submit(res, await readBody(req));
    if (req.method === 'POST' && path === '/__submit-timeout') {
      const { address, on } = JSON.parse((await readBody(req)) || '{}');
      if (on) slowSubmit.add(address); else slowSubmit.delete(address);
      return send(res, 200, { ok: true });
    }
    const t = path.match(/^\/transactions\/([0-9a-f]{64})(\/(?:payments|operations))?$/);
    if (req.method === 'GET' && t) {
      if (failing.has(t[1])) return send(res, 500, { title: 'Internal Server Error' });
      const found = transactions.get(t[1]);
      if (!found) return send(res, 404, { title: 'Resource Missing', status: 404 });
      return send(res, 200, t[2] ? { _embedded: { records: found.records.map((r) => ({ ...r, transaction: undefined })) } } : found.tx);
    }
    if (req.method === 'POST' && path === '/__payment') {
      const p = JSON.parse((await readBody(req)) || '{}');
      p.hash ??= randomBytes(32).toString('hex');
      p.createdAt ??= new Date().toISOString();
      const txLedger = ++ledger;
      p.operationId = String(BigInt(txLedger) * 4294967296n + 1n);
      const list = payments.get(p.to) ?? [];
      list.push(p);
      payments.set(p.to, list);
      transactions.set(p.hash, { tx: { hash: p.hash, successful: p.successful !== false, ledger: txLedger, operation_count: 1, memo_type: p.memoType ?? (p.memo ? 'text' : 'none'), memo: p.memo, created_at: p.createdAt }, records: [record(p, list.length)] });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && path === '/__account') {
      const { address, exists, usdcIssuer, balance } = JSON.parse((await readBody(req)) || '{}');
      accounts.set(address, { ...accounts.get(address), exists, usdcIssuer, ...(balance ? { balance } : {}) });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && path === '/__fail') {
      const { address, on } = JSON.parse((await readBody(req)) || '{}');
      if (on) failing.add(address); else failing.delete(address);
      return send(res, 200, { ok: true });
    }
    // Testnet's faucet, which activates an account.
    if (req.method === 'GET' && path === '/friendbot') { account(url.searchParams.get('addr')).exists = true; return send(res, 200, { successful: true }); }
    const m = path.match(/^\/accounts\/([^/]+)(\/payments)?$/);
    if (req.method === 'GET' && m) {
      const address = decodeURIComponent(m[1]);
      if (failing.has(address)) return send(res, 500, { title: 'Internal Server Error' });
      const acct = account(address);
      if (!acct.exists) return send(res, 404, { title: 'Resource Missing', status: 404 });
      if (!m[2]) {
        const balances = [{ asset_type: 'native', balance: acct.balance }];
        if (acct.usdcIssuer) balances.push({ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: acct.usdcIssuer, balance: acct.balance });
        return send(res, 200, {
          id: address, account_id: address, sequence: String(acct.sequence), subentry_count: 0, last_modified_ledger: 1,
          thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 }, flags: { auth_required: false, auth_revocable: false, auth_immutable: false, auth_clawback_enabled: false },
          balances, signers: [{ key: address, weight: 1, type: 'ed25519_public_key' }], data: {}, paging_token: address,
        });
      }
      const q = url.searchParams;
      const all = (payments.get(address) ?? []).map((p, i) => record(p, i + 1));
      let list = q.get('include_failed') === 'false' ? all.filter((r) => r.transaction_successful) : all;
      list = list.slice().reverse(); // newest first, like order=desc
      const cursor = Number(q.get('cursor') ?? Infinity);
      list = list.filter((r) => Number(r.paging_token) < cursor);
      const limit = Math.min(Number(q.get('limit') ?? 10), 200);
      const page = list.slice(0, limit);
      const next = new URL(url);
      if (page.length) next.searchParams.set('cursor', page[page.length - 1].paging_token);
      const base = `http://localhost:${PORT}`;
      return send(res, 200, {
        _links: { next: { href: `${base}${next.pathname}${next.search}` } },
        _embedded: { records: page.map((r) => (q.get('join') === 'transactions' ? r : { ...r, transaction: undefined })) },
      });
    }
    return send(res, 404, { title: 'Resource Missing' });
  } catch {
    return send(res, 500, { title: 'fake Horizon failed' });
  }
}).listen(PORT, () => console.log(`fake Horizon listening on ${PORT}`));
