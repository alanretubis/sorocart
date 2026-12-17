import { Account, Address, Asset, Contract, Networks, rpc, scValToNative, TransactionBuilder, type xdr } from '@stellar/stellar-sdk';
import type { EscrowConfig } from './service';

const NO_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const TIMEOUT_MS = 10_000;

// What a holding contract says about itself, read from the network.
export interface EscrowState {
  reference: string;
  amount: bigint;
  platformFee: number;
  usdcContract: string;
  roles: { approver: string; receiver: string; platform: string; releaseSigner: string; resolver: string };
  approved: boolean; disputed: boolean; released: boolean; resolved: boolean;
  // USDC in the contract now, in the network's smallest unit.
  balance: bigint;
}

export const usdcContractOf = (issuer: string) => new Asset('USDC', issuer).contractId(Networks.TESTNET);

async function read(server: rpc.Server, contract: string, name: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const transaction = new TransactionBuilder(new Account(NO_ACCOUNT, '0'), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contract).call(name, ...args)).setTimeout(30).build();
  const simulated = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(simulated) || !simulated.result) throw new Error('The holding contract could not be read');
  return scValToNative(simulated.result.retval);
}

// Read by simulation, which needs no account, signature or fee. Throws when it cannot be read or is not such a contract.
export async function readEscrow(config: EscrowConfig, contractId: string): Promise<EscrowState> {
  const server = new rpc.Server(config.rpcUrl, { timeout: TIMEOUT_MS, allowHttp: config.rpcUrl.startsWith('http://') });
  const found = (await read(server, contractId, 'get_escrow')) as {
    engagement_id: string; amount: bigint; platform_fee: number; trustline: { address: string };
    roles: Record<'approver' | 'receiver' | 'platform' | 'release_signer' | 'dispute_resolver', string>;
    flags: { disputed: boolean; released: boolean; resolved: boolean }; milestones: { approved: boolean }[];
  };
  const usdcContract = found.trustline.address;
  const balance = (await read(server, usdcContract, 'balance', new Address(contractId).toScVal())) as bigint;
  return {
    reference: found.engagement_id, amount: BigInt(found.amount), platformFee: Number(found.platform_fee), usdcContract,
    roles: {
      approver: found.roles.approver, receiver: found.roles.receiver, platform: found.roles.platform,
      releaseSigner: found.roles.release_signer, resolver: found.roles.dispute_resolver,
    },
    approved: found.milestones.length > 0 && found.milestones.every((m) => m.approved === true),
    disputed: found.flags.disputed === true, released: found.flags.released === true, resolved: found.flags.resolved === true,
    balance: BigInt(balance),
  };
}
