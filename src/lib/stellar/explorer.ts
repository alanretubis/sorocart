/** A transaction on the public Stellar explorer, for the given network. */
export function explorerTxUrl(network: 'testnet' | 'public', hash: string): string {
  return `https://stellar.expert/explorer/${network}/tx/${encodeURIComponent(hash)}`;
}
