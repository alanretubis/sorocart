import { getHanaWallet } from './hana';
import { WALLET_NOT_FOUND } from './varial';

export type StellarWallet = 'Varial' | 'Hana' | 'xBull';
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

interface WalletOptions {
  address: string;
  networkPassphrase: string;
}
interface XBullError {
  error: { code?: number; message?: string };
}
interface XBullProvider {
  getAddress(): Promise<{ address: string } | XBullError>;
  signMessage(message: string, options: WalletOptions): Promise<{ signedMessage: string; signerAddress: string } | XBullError>;
  signTransaction(request: { xdr: string; opts: WalletOptions }): Promise<{ signedTxXdr: string; signerAddress?: string } | XBullError>;
}

function getXBullWallet(): XBullProvider | undefined {
  if (typeof window === 'undefined') return;
  const provider = (window as Window & { xBullSDK?: XBullProvider }).xBullSDK;
  if (typeof provider?.getAddress === 'function' && typeof provider.signMessage === 'function' &&
      typeof provider.signTransaction === 'function') return provider;
}

export function availableWallets(): StellarWallet[] {
  const wallets: StellarWallet[] = ['Varial'];
  if (getHanaWallet()) wallets.push('Hana');
  if (getXBullWallet()) wallets.push('xBull');
  return wallets;
}

type WalletErrorKind = 'not-installed' | 'cancelled' | 'wrong-network' | 'wrong-account' | 'failed';
export class WalletError extends Error {
  constructor(readonly kind: WalletErrorKind, message?: string) {
    super(message ?? 'Wallet verification failed. Please try again.');
  }
}

function walletError(error: unknown): WalletError {
  const details = error as { code?: number; message?: string } | null;
  const message = typeof details?.message === 'string' ? details.message : undefined;
  const cancelled = details?.code === -4 || details?.code === 4001;
  return new WalletError(cancelled ? 'cancelled' : 'failed', message);
}

interface WalletConnection {
  address: string;
  signMessage(message: string): Promise<string | Uint8Array>;
  signTransaction(xdr: string): Promise<string>;
}

export async function connectWallet(wallet: StellarWallet, networkPassphrase: string, intent: 'verify' | 'pay'): Promise<WalletConnection> {
  if (networkPassphrase !== TESTNET_PASSPHRASE) throw new WalletError('wrong-network', 'Choose Stellar Testnet in your wallet.');
  try {
    switch (wallet) {
      case 'Hana': {
        const provider = getHanaWallet();
        if (!provider) throw new WalletError('not-installed', 'Open the Hana extension and try again.');
        const address = await provider.getPublicKey();
        if (!address) throw new WalletError('failed', 'Hana did not provide an account.');
        return {
          address,
          signMessage: async (message) => {
            try { return await provider.signMessage({ message, accountToSign: address }); }
            catch (error) { throw walletError(error); }
          },
          signTransaction: async (xdr) => {
            try { return await provider.signTransaction({ xdr, accountToSign: address, networkPassphrase }); }
            catch (error) { throw walletError(error); }
          },
        };
      }
      case 'xBull': {
        const provider = getXBullWallet();
        if (!provider) throw new WalletError('not-installed', 'Open the xBull extension and try again.');
        const account = await provider.getAddress();
        if ('error' in account) throw walletError(account.error);
        const { address } = account;
        if (!address) throw new WalletError('failed', 'xBull did not provide an account.');
        const opts = { address, networkPassphrase };
        return {
          address,
          signMessage: async (message) => {
            const result = await provider.signMessage(message, opts);
            if ('error' in result) throw walletError(result.error);
            if (result.signerAddress !== address) throw new WalletError('wrong-account', 'xBull signed with a different account.');
            return result.signedMessage;
          },
          signTransaction: async (xdr) => {
            let result;
            try { result = await provider.signTransaction({ xdr, opts }); }
            catch (error) { throw walletError(error); }
            if ('error' in result) throw walletError(result.error);
            if (result.signerAddress && result.signerAddress !== address) throw new WalletError('wrong-account');
            return result.signedTxXdr;
          },
        };
      }
      case 'Varial': {
        const provider = await import('@stellar/freighter-api');
        const connection = await provider.isConnected();
        if (connection.error || !connection.isConnected) {
          if (intent === 'verify' && connection.error) throw walletError(connection.error);
          throw new WalletError('not-installed', WALLET_NOT_FOUND);
        }
        const account = await provider.requestAccess();
        if (account.error || !account.address) throw walletError(account.error);
        const opts = { address: account.address, networkPassphrase };
        if (intent === 'pay') {
          const network = await provider.getNetworkDetails();
          if (network.error) throw walletError(network.error);
          if (network.networkPassphrase !== networkPassphrase) throw new WalletError('wrong-network');
        }
        return {
          address: account.address,
          signMessage: async (message) => {
            const result = await provider.signMessage(message, opts);
            if (result.error) throw walletError(result.error);
            if (!result.signedMessage || result.signerAddress !== opts.address) {
              throw new WalletError('wrong-account', 'The wallet signed with a different account.');
            }
            return result.signedMessage;
          },
          signTransaction: async (xdr) => {
            const result = await provider.signTransaction(xdr, opts);
            if (result.error || !result.signedTxXdr) throw walletError(result.error);
            if (result.signerAddress !== opts.address) throw new WalletError('wrong-account');
            return result.signedTxXdr;
          },
        };
      }
    }
  } catch (error) {
    throw error instanceof WalletError ? error : walletError(error);
  }
}
