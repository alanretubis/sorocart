/** @jest-environment node */
import { Keypair, nativeToScVal, rpc, type Transaction } from '@stellar/stellar-sdk';
import { readEscrow, usdcContractOf } from '../contract';
import { escrowConfig } from '../service';

const config = escrowConfig({ TRUSTLESS_WORK_API_KEY: 'key', ESCROW_SIGNER_SECRET: Keypair.random().secret() })!;
const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const ID = 'CCDGQRIKGFVV5A3OVOTJQFXKRSY35XOUFSP4UE47WUH2PZNHOMARLKLH';
const state = (milestones: { approved: boolean }[]) => ({
  engagement_id: 'order-1', amount: BigInt(15000000), platform_fee: 0, trustline: { address: USDC }, milestones,
  roles: { approver: 'A', receiver: 'R', platform: 'P', release_signer: 'S', dispute_resolver: 'D' }, flags: { disputed: false, released: true, resolved: false },
});
const answers = (...values: unknown[]) => {
  const simulate = jest.spyOn(rpc.Server.prototype, 'simulateTransaction');
  values.forEach((v) => simulate.mockResolvedValueOnce({ result: { retval: nativeToScVal(v), auth: [] } } as never));
  return simulate;
};
afterEach(() => jest.restoreAllMocks());

test('knows the Testnet USDC contract of the issuer', () => {
  expect(usdcContractOf('GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5')).toBe(USDC);
});
test('reads the contract and the USDC in it', async () => {
  const simulate = answers(state([{ approved: true }]), BigInt(15000000));
  expect(await readEscrow(config, ID)).toEqual({
    reference: 'order-1', amount: BigInt(15000000), platformFee: 0, usdcContract: USDC, balance: BigInt(15000000),
    roles: { approver: 'A', receiver: 'R', platform: 'P', releaseSigner: 'S', resolver: 'D' }, approved: true, disputed: false, released: true, resolved: false,
  });
  expect((simulate.mock.calls[0][0] as Transaction).operations).toHaveLength(1);
});
test('a contract without steps is not approved', async () => {
  answers(state([]), BigInt(0));
  expect((await readEscrow(config, ID)).approved).toBe(false);
});
test('throws when the network cannot answer', async () => {
  jest.spyOn(rpc.Server.prototype, 'simulateTransaction').mockResolvedValueOnce({ error: 'missing' } as never);
  await expect(readEscrow(config, ID)).rejects.toThrow('could not be read');
});
