// A stand-in for the parts of Gaian's sandbox the app uses, for browser tests only. It is started by
// playwright.config.ts and reached only through GAIAN_TEST_ENDPOINT. Like the sandbox, it approves a made-up identity,
// prepares a real Stellar payment, and completes a payout only once that payment is on the (fake) network.
import { createServer } from 'node:http';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';

const PORT = 3107;
const HORIZON = 'http://localhost:3102';
const ISSUER = process.env.TEST_USDC_ISSUER;
const DEPOSIT = Keypair.random().publicKey();
const people = new Map(), quotes = new Map(), orders = new Map();

const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
const reply = (res, status, data, code) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: { code, message: 'refused' } })); };

createServer(async (req, res) => {
  const { pathname: path } = new URL(req.url, `http://localhost:${PORT}`);
  if (path === '/__health') return reply(res, 200, {});
  try {
    const raw = await readBody(req), h = req.headers;
    const signature = createHmac('sha256', 'test-gaian-secret').update(`test-gaian-key${req.method}${path}${raw}${h['x-gaian-timestamp']}`).digest('base64').replace(/\+/g, '-').replace(/\//g, '_');
    if (!h['x-request-id'] || h['x-gaian-signature'] !== signature) return reply(res, 401, null, 'AUTH_FAILED');
    const body = raw ? JSON.parse(raw) : {};
    const [, kind, id, rest] = path.match(/^\/api\/v2\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/) ?? [];
    if (kind === 'users' && !id) { const userId = randomUUID(); people.set(userId, 'NOT_STARTED'); return reply(res, 200, { userId }); }
    if (kind === 'users' && rest === 'kyc') { people.set(id, 'APPROVED'); return reply(res, 200, { kycStatus: 'PROCESSING' }); }
    if (kind === 'users' && rest === 'markets') return reply(res, 200, { markets: { VN: { status: people.get(id) } } });
    if (kind === 'parseQr' || kind === 'quote') {
      if (!body.qrString.startsWith('000201')) return reply(res, 400, null, 'QR_INVALID');
      const qrInfo = { isValid: true, country: 'VN', bankName: 'Test Bank', beneficiaryName: 'SAMPLE ACCOUNT', accountNumber: '9704000000000018' };
      if (kind === 'parseQr') return reply(res, 200, qrInfo);
      if (people.get(body.userId) !== 'APPROVED') return reply(res, 403, null, 'USER_NOT_ELIGIBLE');
      const quoteId = randomUUID(), base = body.amount / 26000, settlementAmount = (base + 0.2).toFixed(7), expiresAt = new Date(Date.now() + 180_000).toISOString();
      quotes.set(quoteId, { settlementAmount, payer: body.fromAddress, expiresAt });
      return reply(res, 200, { quoteId, settlementAmount, settlementBaseUsd: base.toFixed(7), settlementCurrency: 'USDC', chainId: body.chainId, fiatAmount: body.amount, fiatCurrency: 'VND', qrInfo, expiresAt });
    }
    if (kind === 'orders' && !id) {
      const quote = quotes.get(body.quoteId);
      if (!quotes.delete(body.quoteId)) return reply(res, 409, null, 'CONFLICT');
      await fetch(`${HORIZON}/__account`, { method: 'POST', body: JSON.stringify({ address: DEPOSIT, exists: true, usdcIssuer: ISSUER }) });
      const { sequence } = await (await fetch(`${HORIZON}/accounts/${quote.payer}`)).json();
      const memo = randomBytes(6).toString('hex'), orderId = randomUUID();
      const tx = new TransactionBuilder(new Account(quote.payer, sequence), { fee: '100', networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: DEPOSIT, asset: new Asset('USDC', ISSUER), amount: quote.settlementAmount })).addMemo(Memo.text(memo)).setTimeout(180).build();
      orders.set(orderId, { status: 1, memo });
      return reply(res, 200, { orderId, status: 1, depositAddress: DEPOSIT, memo, encodedTransaction: tx.toXDR(), expiresAt: quote.expiresAt });
    }
    const order = kind === 'orders' && orders.get(id);
    if (!order) return reply(res, 404, null, 'NOT_FOUND');
    if (rest === 'verify') {
      const found = await fetch(`${HORIZON}/transactions/${body.transactionHash}`);
      const good = found.ok && (await found.json()).memo === order.memo;
      if (good) order.status = 10;
      return reply(res, 200, { orderId: id, status: !found.ok ? 0 : good ? 1 : 2 });
    }
    return reply(res, 200, { orderId: id, status: order.status });
  } catch { return reply(res, 500, null, 'INTERNAL'); }
}).listen(PORT, () => console.log(`fake Gaian listening on ${PORT}`));
