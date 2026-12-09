// A stand-in for Google's OAuth endpoints, for browser tests only. It is started by
// playwright.config.ts and only reached through env-configured URLs that the app ignores in production.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const PORT = 3101;
const ISSUER = `http://localhost:${PORT}`;
const sessions = new Map(); // test session id -> { identity, mode }
const codes = new Map(); // code -> { clientId, nonce, challenge, identity, mode }
const inboxes = new Map(); // unique test email address -> latest shopper code

const parseCookies = (header = '') => Object.fromEntries(header.split(';').map((p) => p.trim().split('=')).filter((p) => p[0]));
const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? '' : JSON.stringify(body)); };

function sessionFor(req, res) {
  const id = parseCookies(req.headers.cookie)['fake-google'] || randomBytes(8).toString('hex');
  if (!sessions.has(id)) sessions.set(id, { identity: { sub: 'default-sub', email: 'default@example.com', name: 'Default Shopper' }, mode: 'normal' });
  const cookie = `fake-google=${id}; Path=/; SameSite=Lax`;
  res.setHeader('Set-Cookie', cookie);
  return sessions.get(id);
}

createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const session = sessionFor(req, res);
  try {
    if (url.pathname === '/__health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && url.pathname === '/email') {
      if (req.headers.authorization !== 'Bearer test-email-key') return send(res, 401, {});
      const { to, text } = JSON.parse(await readBody(req));
      const code = text?.match(/\b\d{8}\b/)?.[0];
      if (!Array.isArray(to) || to.length !== 1 || !code) return send(res, 400, {});
      inboxes.set(to[0], code);
      return send(res, 200, { id: 'test-email' });
    }
    if (req.method === 'GET' && url.pathname === '/__email') {
      const address = url.searchParams.get('to');
      const code = inboxes.get(address);
      inboxes.delete(address);
      return code ? send(res, 200, { code }) : send(res, 404, {});
    }
    if (req.method === 'POST' && url.pathname === '/__identity') {
      session.identity = JSON.parse((await readBody(req)) || '{}');
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/__mode') {
      session.mode = JSON.parse((await readBody(req)) || '{}').mode;
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/authorize') {
      const q = url.searchParams;
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('state', q.get('state') ?? '');
      if (session.mode === 'deny') back.searchParams.set('error', 'access_denied');
      else {
        const code = randomBytes(12).toString('hex');
        codes.set(code, { clientId: q.get('client_id'), nonce: q.get('nonce'), challenge: q.get('code_challenge'), identity: session.identity, mode: session.mode });
        back.searchParams.set('code', code);
      }
      res.writeHead(302, { Location: back.toString(), 'Set-Cookie': res.getHeader('Set-Cookie') });
      return res.end();
    }
    if (req.method === 'POST' && url.pathname === '/token') {
      const form = new URLSearchParams(await readBody(req));
      const entry = codes.get(form.get('code') ?? '');
      codes.delete(form.get('code') ?? ''); // a code works once
      if (!entry || form.get('client_id') !== entry.clientId) return send(res, 400, { error: 'invalid_grant' });
      const clientSecret = entry.clientId === 'test-client' ? 'test-secret' : 'store-test-secret';
      if (form.get('client_secret') !== clientSecret) return send(res, 401, { error: 'invalid_client' });
      const verifier = form.get('code_verifier') ?? '';
      if (createHash('sha256').update(verifier).digest('base64url') !== entry.challenge) return send(res, 400, { error: 'invalid_grant' });
      if (entry.mode === 'slow-token') await new Promise((r) => setTimeout(r, 12_000));
      const { sub, email, name, emailVerified = true } = entry.identity;
      const claims = { iss: ISSUER, aud: form.get('client_id') ?? entry.clientId, sub, email, email_verified: emailVerified, name, nonce: entry.nonce, exp: Math.floor(Date.now() / 1000) + 600 };
      return send(res, 200, { id_token: `${b64({ alg: 'none' })}.${b64(claims)}.fake` });
    }
    return send(res, 404, { error: 'not found' });
  } catch {
    return send(res, 500, { error: 'fake google failed' });
  }
}).listen(PORT, () => console.log(`fake Google listening on ${PORT}`));
