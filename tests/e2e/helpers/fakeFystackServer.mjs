// A stand-in for the parts of Fystack (managed wallets) the app uses, for browser tests only. It is started by
// playwright.config.ts and reached only through FYSTACK_TEST_ENDPOINT. A new wallet's account does not exist on the
// fake Horizon until it is activated, and cannot hold USDC until that asset is added, as on the real services.
import { createServer } from 'node:http';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';

const PORT = 3105;
const HORIZON = 'http://localhost:3102';
const XLM = 'c3f7a0b2-4d8e-4f26-8b3c-9e5d2f7a1b66', USDC = 'e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b';
const ISSUER = process.env.TEST_USDC_ISSUER;
const wallets = new Map(); // id -> { address, [asset id]: amount, withdrawals: Map }

const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
const reply = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: status < 400, code: 0, message: status < 400 ? 'success' : 'refused', data })); };
const onHorizon = (data) => fetch(`${HORIZON}/__account`, { method: 'POST', body: JSON.stringify(data) });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/__health') return reply(res, 200, {});
  try {
    const raw = await readBody(req);
    if (url.pathname === '/__fund') {
      const { address, XLM: xlm, USDC: usdc } = JSON.parse(raw);
      const wallet = [...wallets.values()].find((w) => w.address === address);
      Object.assign(wallet, { [XLM]: xlm, [USDC]: usdc });
      return reply(res, 200, {});
    }
    const canonical = `method=${req.method}&path=${url.pathname}&timestamp=${req.headers['access-timestamp']}&body=${raw}`;
    const sign = Buffer.from(createHmac('sha256', 'test-fystack-secret').update(canonical).digest('hex')).toString('base64');
    if (req.headers['access-api-key'] !== 'test-fystack-key' || req.headers['access-sign'] !== sign) return reply(res, 401, null);
    const path = url.pathname.replace('/api/v1', '');
    if (req.method === 'POST' && path === '/wallets') {
      if (!/^[A-Za-z0-9 .,!?_-]+$/.test(JSON.parse(raw).name)) return reply(res, 400, null);
      const id = randomUUID(), address = Keypair.random().publicKey();
      wallets.set(id, { address, [XLM]: 0, [USDC]: 0, withdrawals: new Map() });
      await onHorizon({ address, exists: false });
      return reply(res, 200, { wallet_id: id });
    }
    const [, id, rest] = path.match(/^\/wallets\/([^/]+)\/(.+)$/) ?? [];
    const wallet = wallets.get(id);
    if (!wallet) return reply(res, 404, null);
    if (rest === 'deposit-address') return reply(res, 200, { address: wallet.address });
    if (req.method === 'PUT' && rest === `asset/${USDC}`) { await onHorizon({ address: wallet.address, exists: true, usdcIssuer: ISSUER }); wallet[XLM] ||= 10000; return reply(res, 200, {}); }
    if (rest === 'balances') return reply(res, 200, [XLM, USDC].map((asset) => ({ asset_id: asset, available_balance: String(wallet[asset]) })));
    if (req.method === 'POST' && rest === 'request-withdrawal') {
      const key = req.headers['x-idempotency-key'];
      if (!wallet.withdrawals.has(key)) {
        const { asset_id: asset, amount } = JSON.parse(raw);
        if (Number(amount) > wallet[asset]) return reply(res, 400, null);
        wallet[asset] -= Number(amount);
        wallet.withdrawals.set(key, { id: randomUUID(), status: 'SUCCESS', transaction: { tx_hash: randomBytes(32).toString('hex') } });
      }
      return reply(res, 200, { auto_approved: true, withdrawal: { id: wallet.withdrawals.get(key).id, status: 'PROCESSING' } });
    }
    const found = [...wallet.withdrawals.values()].find((w) => rest === `withdrawals/${w.id}`);
    return found ? reply(res, 200, found) : reply(res, 404, null);
  } catch { return reply(res, 500, null); }
}).listen(PORT, () => console.log(`fake Fystack listening on ${PORT}`));
