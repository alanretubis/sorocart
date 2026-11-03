import * as StellarSdk from '@stellar/stellar-sdk';

export const STELLAR_NETWORK = process.env.NEXT_PUBLIC_STELLAR_NETWORK || 'testnet';
export const HORIZON_URL = process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';

export const server = new StellarSdk.Horizon.Server(HORIZON_URL);

export async function getAccountInfo(publicKey: string) {
  try {
    return await server.loadAccount(publicKey);
  } catch (error) {
    console.error('Error fetching account info:', error);
    throw error;
  }
}
