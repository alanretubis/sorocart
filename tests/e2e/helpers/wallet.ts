import { createHash } from 'node:crypto';
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import type { Page } from '@playwright/test';
import { FAKE_HORIZON_URL } from './test-stellar';

const TESTNET = 'Test SDF Network ; September 2015';
const REJECTED = { apiError: { code: -4, message: 'The user rejected this request.' } };

export interface WalletOptions {
  /** Decline the first sign-in message, then accept. */
  rejectFirst?: boolean;
  /** Decline every transaction signature. */
  rejectSign?: boolean;
  /** The network Freighter reports (Testnet by default). */
  networkPassphrase?: string;
  /** Sign transactions with this key instead (a wallet that switched accounts). */
  signWith?: Keypair;
  /** Runs (in Node) while the signing popup is "open", before the transaction is signed. */
  beforeSign?: () => Promise<void>;
}

type BridgeMessage = { type: string; blob?: string; transactionXdr?: string; networkPassphrase?: string };

// Stub only the installed extension's message bridge. Real app code requests and verifies a real server
// challenge, and builds and submits real transactions; the ephemeral signing key stays in Node.
export async function installWallet(page: Page, key: Keypair, opts: boolean | WalletOptions = {}) {
  const options: WalletOptions = typeof opts === 'boolean' ? { rejectFirst: opts } : opts;
  let declined = false;
  await page.exposeBinding('walletTestReply', async (_source, message: BridgeMessage) => {
    if (message.type === 'SUBMIT_BLOB') {
      if (options.rejectFirst && !declined) { declined = true; return REJECTED; }
      if (typeof message.blob !== 'string') throw new Error('Missing signing message');
      return { signedBlob: Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${message.blob}`).digest())).toString('base64'), signerAddress: key.publicKey() };
    }
    if (message.type === 'SUBMIT_TRANSACTION') {
      if (options.rejectSign) return REJECTED;
      if (options.beforeSign) await options.beforeSign();
      if (typeof message.transactionXdr !== 'string') throw new Error('Missing transaction');
      const signer = options.signWith ?? key;
      const tx = TransactionBuilder.fromXDR(message.transactionXdr, message.networkPassphrase ?? TESTNET);
      tx.sign(signer);
      return { signedTransaction: tx.toXDR(), signerAddress: signer.publicKey() };
    }
    if (message.type === 'REQUEST_NETWORK_DETAILS') {
      const passphrase = options.networkPassphrase ?? TESTNET;
      return { networkDetails: { network: passphrase === TESTNET ? 'TESTNET' : 'PUBLIC', networkName: 'Test', networkUrl: FAKE_HORIZON_URL, networkPassphrase: passphrase, sorobanRpcUrl: '' } };
    }
    return { isConnected: true, isAllowed: true, publicKey: key.publicKey() };
  });
  await page.addInitScript(() => {
    window.addEventListener('message', async (event) => {
      if (event.source !== window || event.data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return;
      const bridge = window as unknown as { walletTestReply: (message: BridgeMessage) => Promise<Record<string, unknown>> };
      const reply = await bridge.walletTestReply(event.data);
      window.postMessage({ source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: event.data.messageId, ...reply }, window.location.origin);
    });
  });
  return {
    switchTo(next: Keypair) { key = next; },
    /** Change how later requests are answered (e.g. accept signing after a rejection). */
    set(next: WalletOptions) { Object.assign(options, next); },
  };
}

export async function installHana(page: Page, key: Keypair) {
  let signOn = TESTNET;
  await page.exposeFunction('hanaTestSignMessage', (message: string) =>
    Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${message}`).digest())).toString('hex'));
  await page.exposeFunction('hanaTestSignTransaction', (xdr: string, networkPassphrase: string) => {
    if (networkPassphrase !== TESTNET) throw new Error('Hana must be asked to sign for Testnet');
    const tx = TransactionBuilder.fromXDR(xdr, signOn);
    tx.sign(key);
    return tx.toXDR();
  });
  await page.addInitScript((address) => {
    const bridge = window as unknown as {
      hanaTestSignMessage(message: string): Promise<string>;
      hanaTestSignTransaction(xdr: string, network: string): Promise<string>;
    };
    Object.assign(window, { hanaWallet: { stellar: {
      getPublicKey: () => Promise.resolve(address),
      signMessage: ({ message, accountToSign }: { message: string; accountToSign: string }) => {
        if (accountToSign !== address) throw new Error('Wrong Hana account');
        return bridge.hanaTestSignMessage(message);
      },
      signTransaction: ({ xdr, accountToSign, networkPassphrase }: { xdr: string; accountToSign: string; networkPassphrase: string }) => {
        if (accountToSign !== address) throw new Error('Wrong Hana account');
        return bridge.hanaTestSignTransaction(xdr, networkPassphrase);
      },
    } } });
  }, key.publicKey());
  return { signOn(network: string) { signOn = network; } };
}

export async function installXBull(page: Page, key: Keypair) {
  let signOn = TESTNET;
  let reject = false;
  let signer = key;
  await page.exposeFunction('xbullTestSignMessage', (message: string) =>
    Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${message}`).digest())).toString('base64'));
  await page.exposeFunction('xbullTestSignTransaction', (xdr: string, networkPassphrase: string) => {
    if (networkPassphrase !== TESTNET) throw new Error('xBull must be asked to sign for Testnet');
    if (reject) return { error: { code: -4, message: 'Request rejected' } };
    const tx = TransactionBuilder.fromXDR(xdr, signOn);
    tx.sign(signer);
    return { signedTxXdr: tx.toXDR() };
  });
  await page.addInitScript(({ address, passphrase }) => {
    const bridge = window as unknown as {
      xbullTestSignMessage(message: string): Promise<string>;
      xbullTestSignTransaction(xdr: string, network: string): Promise<unknown>;
    };
    type Options = { address: string; networkPassphrase: string };
    function verifyOptions(opts: Options) {
      if (opts.address !== address || opts.networkPassphrase !== passphrase) throw new Error('Wrong xBull signing options');
    }
    Object.assign(window, { xBullSDK: {
      getAddress: () => Promise.resolve({ address }),
      signMessage: async (message: string, opts: Options) => {
        verifyOptions(opts);
        return { signedMessage: await bridge.xbullTestSignMessage(message), signerAddress: address };
      },
      signTransaction: ({ xdr, opts }: { xdr: string; opts: Options }) => {
        verifyOptions(opts);
        return bridge.xbullTestSignTransaction(xdr, opts.networkPassphrase);
      },
    } });
  }, { address: key.publicKey(), passphrase: TESTNET });
  return {
    signOn(network: string) { signOn = network; },
    signWith(next: Keypair) { signer = next; },
    rejectSign(next: boolean) { reject = next; },
  };
}
