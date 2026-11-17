// A stand-in for the parts of Horizon that payment checking reads, for browser tests only.
// It is started by playwright.config.ts and reached only through the environment-configured Horizon URL,
// which the app honours on a loopback origin. State is kept per receiving address (see fakeHorizon.ts).
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const PORT = 3102;
const accounts = new Map(); // address -> { exists, usdcIssuer }
const payments = new Map(); // address -> payment[] in the order they were added
const failing = new Set();

const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

function record(p, index) {
  const created = p.createdAt ?? new Date().toISOString();
  const asset = p.asset ?? 'native';
  const memoType = p.memoType ?? (p.memo ? 'text' : 'none');
  const hash = p.hash ?? randomBytes(32).toString('hex');
  const successful = p.successful !== false;
  return {
    id: String(index), paging_token: String(index), type: p.type ?? 'payment', created_at: created,
    transaction_hash: hash, transaction_successful: successful, to: p.to, amount: p.amount,
    ...(asset === 'native' ? { asset_type: 'native' } : { asset_type: asset.code.length > 4 ? 'credit_alphanum12' : 'credit_alphanum4', asset_code: asset.code, asset_issuer: asset.issuer }),
    transaction: { hash, successful, created_at: created, memo_type: memoType, ...(memoType !== 'none' && p.memo != null ? { memo: p.memo } : {}) },
  };
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  try {
    if (path === '/__health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && path === '/__payment') {
      const p = JSON.parse((await readBody(req)) || '{}');
      const list = payments.get(p.to) ?? [];
      list.push(p);
      payments.set(p.to, list);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && path === '/__account') {
      const { address, exists, usdcIssuer } = JSON.parse((await readBody(req)) || '{}');
      accounts.set(address, { exists, usdcIssuer });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && path === '/__fail') {
      const { address, on } = JSON.parse((await readBody(req)) || '{}');
      if (on) failing.add(address); else failing.delete(address);
      return send(res, 200, { ok: true });
    }
    const m = path.match(/^\/accounts\/([^/]+)(\/payments)?$/);
    if (req.method === 'GET' && m) {
      const address = decodeURIComponent(m[1]);
      if (failing.has(address)) return send(res, 500, { title: 'Internal Server Error' });
      const account = accounts.get(address) ?? { exists: true };
      if (!account.exists) return send(res, 404, { title: 'Resource Missing' });
      if (!m[2]) {
        const balances = [{ asset_type: 'native', balance: '100.0000000' }];
        if (account.usdcIssuer) balances.push({ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: account.usdcIssuer, balance: '0.0000000' });
        return send(res, 200, { id: address, balances });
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
