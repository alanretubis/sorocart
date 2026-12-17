/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { escrowConfig, EscrowError, prepare, send } from '../service';

const secret = Keypair.random().secret();
const env = { TRUSTLESS_WORK_API_KEY: 'key', ESCROW_SIGNER_SECRET: secret };
const answer = (status: number, body: unknown) => { global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })) as never; };
const real = global.fetch;
afterEach(() => { global.fetch = real; });

test('is off until both settings are there, and on Testnet only', () => {
  expect(escrowConfig({})).toBeNull();
  expect(escrowConfig({ ...env, TRUSTLESS_WORK_API_KEY: '' })).toBeNull();
  expect(escrowConfig({ ...env, ESCROW_SIGNER_SECRET: 'not a secret' })).toBeNull();
  expect(escrowConfig({ ...env, NEXT_PUBLIC_STELLAR_NETWORK: 'public' })).toBeNull();
  expect(escrowConfig(env)?.endpoint).toBe('https://dev.api.trustlesswork.com');
});
test('makes two different accounts from one secret, always the same ones', () => {
  const [a, b] = [escrowConfig(env)!, escrowConfig(env)!];
  expect(a.platform.secret()).toBe(secret);
  expect(a.resolver.publicKey()).not.toBe(a.platform.publicKey());
  expect(b.resolver.publicKey()).toBe(a.resolver.publicKey());
});
test('a test endpoint is honoured only on this machine', () => {
  expect(escrowConfig({ ...env, ESCROW_TEST_ENDPOINT: 'https://example.com' })?.endpoint).toBe('https://dev.api.trustlesswork.com');
  expect(escrowConfig({ ...env, ESCROW_TEST_ENDPOINT: 'http://127.0.0.1:3106' })).toMatchObject({ endpoint: 'http://127.0.0.1:3106', rpcUrl: 'http://127.0.0.1:3106/rpc' });
});
test('prepare sends the key and returns the unsigned transaction', async () => {
  answer(201, { status: 'SUCCESS', unsignedTransaction: 'AAAA' });
  expect(await prepare(escrowConfig(env)!, '/x', { a: 1 })).toBe('AAAA');
  expect((global.fetch as jest.Mock).mock.calls[0]).toEqual(['https://dev.api.trustlesswork.com/x', expect.objectContaining({ method: 'POST', body: '{"a":1}', headers: expect.objectContaining({ 'x-api-key': 'key' }) })]);
});
test('send returns the new contract, when there is one', async () => {
  answer(200, { status: 'SUCCESS', contractId: 'CCDGQRIKGFVV5A3OVOTJQFXKRSY35XOUFSP4UE47WUH2PZNHOMARLKLH' });
  expect(await send(escrowConfig(env)!, 'AAAA')).toBe('CCDGQRIKGFVV5A3OVOTJQFXKRSY35XOUFSP4UE47WUH2PZNHOMARLKLH');
  answer(200, { status: 'SUCCESS' });
  expect(await send(escrowConfig(env)!, 'AAAA')).toBeNull();
});
test('a refusal is known to be one; anything else may have happened', async () => {
  const config = escrowConfig(env)!;
  answer(400, { message: 'no' });
  await expect(send(config, 'A')).rejects.toMatchObject({ unknown: false });
  answer(500, { message: 'oops' });
  await expect(send(config, 'A')).rejects.toMatchObject({ unknown: true });
  answer(200, { status: 'FAILED' });
  await expect(send(config, 'A')).rejects.toMatchObject({ unknown: true });
  global.fetch = jest.fn().mockRejectedValue(new Error('down')) as never;
  await expect(send(config, 'A')).rejects.toBeInstanceOf(EscrowError);
});
