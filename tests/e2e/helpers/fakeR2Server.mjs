// A stand-in for Cloudflare R2, for browser tests only: started by playwright.config.ts and reached only through
// R2_TEST_ENDPOINT. Like R2 it refuses a request whose signature does not match its method, path and signed headers, so a
// file of another type or size than the app allowed is turned away. Files are kept in memory.
import { createServer } from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const PORT = 3104;
const SECRET = 'test-r2-secret';
const files = new Map(); // /bucket/key -> { type, body }
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'PUT' };
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

function allowed(req, url) {
  const q = url.searchParams;
  const signature = q.get('X-Amz-Signature') ?? '';
  const [, day, region, service, end] = (q.get('X-Amz-Credential') ?? '').split('/');
  const stamp = q.get('X-Amz-Date') ?? '';
  const issued = Date.parse(stamp.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
  if (!(Date.now() <= issued + Number(q.get('X-Amz-Expires')) * 1000)) return false;
  const query = url.search.slice(1).split('&').filter((p) => !p.startsWith('X-Amz-Signature=')).sort().join('&');
  const names = (q.get('X-Amz-SignedHeaders') ?? '').split(';');
  const request = [req.method, url.pathname, query, ...names.map((n) => `${n}:${req.headers[n] ?? ''}`), '', names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', stamp, [day, region, service, end].join('/'), createHash('sha256').update(request).digest('hex')].join('\n');
  const expected = hmac(hmac(hmac(hmac(hmac(`AWS4${SECRET}`, day), region), service), end), toSign).toString('hex');
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const end = (status, headers = {}, body) => { res.writeHead(status, { ...CORS, ...headers }); res.end(body); };
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (url.pathname === '/__health') return end(200, {}, 'ok');
    if (req.method === 'OPTIONS') return end(204);
    const file = files.get(url.pathname);
    // Public reads, as through the bucket's public address.
    if (req.method === 'GET') return file ? end(200, { 'Content-Type': file.type }, file.body) : end(404);
    if (!allowed(req, url)) return end(403);
    if (req.method === 'PUT') { files.set(url.pathname, { type: req.headers['content-type'], body: Buffer.concat(chunks) }); return end(200); }
    if (req.method === 'HEAD') return file ? end(200, { 'Content-Type': file.type, 'Content-Length': file.body.length }) : end(404);
    if (req.method === 'DELETE') { files.delete(url.pathname); return end(204); }
    return end(405);
  });
}).listen(PORT, () => console.log(`fake R2 listening on ${PORT}`));
