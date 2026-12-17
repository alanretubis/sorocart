// A stand-in for Trustless Work and the holding contracts it runs, for browser tests only. It is started by
// playwright.config.ts and reached only through ESCROW_TEST_ENDPOINT. It prepares real Stellar transactions, keeps the
// real contract's rules about who may do what and when, and answers the contract reads the app makes (/rpc).
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { Account, Address, Asset, Contract, Keypair, nativeToScVal, Networks, scValToNative, SorobanDataBuilder, StrKey, TransactionBuilder } from '@stellar/stellar-sdk';

const PORT = 3106;
const USDC = new Asset('USDC', process.env.TEST_USDC_ISSUER).contractId(Networks.TESTNET);
const FEE_ACCOUNT = Keypair.random().publicKey();
const contracts = new Map(); // id -> { state, balance, paid: [address] }
const deploys = new Map(); // transaction hash -> contract

const readBody = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
const reply = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
const addr = (a) => new Address(a).toScVal();
const units = (amount) => BigInt(Math.round(Number(amount) * 1e7));
const i128 = (value) => nativeToScVal(value, { type: 'i128' });
const hex = (bytes) => Buffer.from(bytes).toString('hex');
const unsigned = (signer, contract, name, ...args) => new TransactionBuilder(new Account(signer, String(Date.now())), { fee: '1000', networkPassphrase: Networks.TESTNET })
  .addOperation(new Contract(contract).call(name, ...args)).setTimeout(300).build();

// The contract's own rules. Returns a problem, or nothing when the step was carried out.
function carryOut(id, name, signer, args) {
  const found = contracts.get(id);
  if (!found) return 'no such contract';
  const { state } = found, { roles, flags, milestones } = state;
  const open = !flags.released && !flags.resolved;
  if (!open) return 'already settled';
  if (name === 'fund_escrow') { found.balance += args[2]; return; }
  if (name === 'approve_milestone') { if (signer !== roles.approver) return 'not the approver'; milestones[0].approved = true; return; }
  if (name === 'dispute_escrow') { if (signer === roles.dispute_resolver || flags.disputed) return 'cannot dispute'; flags.disputed = true; return; }
  if (!found.balance) return 'empty';
  if (name === 'release_funds') {
    if (signer !== roles.release_signer || !milestones[0].approved || flags.disputed) return 'cannot release';
    flags.released = true; found.paid.push(roles.receiver);
  } else if (name === 'resolve_dispute') {
    if (signer !== roles.dispute_resolver || !flags.disputed) return 'cannot resolve';
    flags.resolved = true; flags.disputed = false; found.paid.push(Object.keys(args[2])[0]);
  } else return 'unknown step';
  found.balance = BigInt(0);
}

function prepare(path, b) {
  switch (path) {
    case '/deployer/single-release': {
      const id = StrKey.encodeContract(randomBytes(32));
      const tx = unsigned(b.signer, id, 'tw_new_single_release_escrow');
      const r = b.roles;
      deploys.set(hex(tx.hash()), { id, value: { balance: BigInt(0), paid: [], state: {
        engagement_id: b.engagementId, amount: units(b.amount), platform_fee: b.platformFee, trustline: { address: USDC },
        roles: { approver: r.approver, receiver: r.receiver, service_provider: r.serviceProvider, platform: r.platformAddress, release_signer: r.releaseSigner, dispute_resolver: r.disputeResolver },
        flags: { disputed: false, released: false, resolved: false }, milestones: b.milestones.map((m) => ({ ...m, approved: false })),
      } } });
      return tx;
    }
    case '/escrow/single-release/fund-escrow': return unsigned(b.signer, b.contractId, 'fund_escrow', addr(b.signer), nativeToScVal('expected'), i128(units(b.amount)));
    case '/escrow/single-release/approve-milestone': return unsigned(b.approver, b.contractId, 'approve_milestone', nativeToScVal(Number(b.milestoneIndex), { type: 'u32' }), addr(b.approver));
    case '/escrow/single-release/release-funds': return unsigned(b.releaseSigner, b.contractId, 'release_funds', addr(b.releaseSigner), addr(FEE_ACCOUNT));
    case '/escrow/single-release/dispute-escrow': return unsigned(b.signer, b.contractId, 'dispute_escrow', addr(b.signer));
    case '/escrow/single-release/resolve-dispute': return unsigned(b.disputeResolver, b.contractId, 'resolve_dispute', addr(b.disputeResolver), addr(FEE_ACCOUNT),
      nativeToScVal(new Map(b.distributions.map((d) => [addr(d.address), i128(units(d.amount))]))));
    default: return null;
  }
}

function call(xdr) {
  const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET), { invokeContract: c } = tx.operations[0].func;
  return { tx, id: Address.fromScAddress(c.contractAddress).toString(), name: new TextDecoder().decode(c.functionName.bytes), args: c.args.map((a) => scValToNative(a)) };
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://localhost:${PORT}`);
  if (pathname === '/__health') return reply(res, 200, {});
  try {
    const body = JSON.parse(await readBody(req));
    // What left each contract, for the tests: the addresses paid, in order.
    if (pathname === '/__paid') return reply(res, 200, contracts.get(body.contractId)?.paid ?? []);
    if (pathname === '/rpc') {
      const { id, name, args } = call(body.params.transaction);
      const value = name === 'get_escrow' ? nativeToScVal(contracts.get(id).state) : i128(contracts.get(args[0])?.balance ?? BigInt(0));
      return reply(res, 200, { jsonrpc: '2.0', id: body.id, result: {
        latestLedger: 1, minResourceFee: '1', events: [], transactionData: new SorobanDataBuilder().build().toXDR('base64'), results: [{ auth: [], xdr: value.toXDR('base64') }],
      } });
    }
    if (req.headers['x-api-key'] !== 'test-escrow-key') return reply(res, 401, { statusCode: 401 });
    if (pathname === '/helper/send-transaction') {
      const { tx, id, name, args } = call(body.signedXdr), hash = tx.hash();
      if (!tx.signatures.some((s) => Keypair.fromPublicKey(tx.source).verify(hash, s.signature))) return reply(res, 400, { message: 'not signed by its source' });
      const made = deploys.get(hex(hash));
      if (made) { contracts.set(made.id, made.value); return reply(res, 200, { status: 'SUCCESS', message: 'ok', contractId: made.id }); }
      const problem = carryOut(id, name, tx.source, args);
      return problem ? reply(res, 400, { message: problem }) : reply(res, 200, { status: 'SUCCESS', message: 'ok' });
    }
    const tx = prepare(pathname, body);
    return tx ? reply(res, 201, { status: 'SUCCESS', unsignedTransaction: tx.toXDR() }) : reply(res, 404, {});
  } catch (error) { return reply(res, 500, { message: String(error) }); }
}).listen(PORT, () => console.log(`fake escrow service listening on ${PORT}`));
